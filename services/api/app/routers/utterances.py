from fastapi import APIRouter, Depends

from app.access import require_role, session_for
from app.db import pool
from app.errors import ApiException, not_found
from app.live import LiveSession, registry
from app.models.contracts import (
    GraphEvent,
    Transcript,
    TranscriptEvent,
    UtteranceContext,
    UtterancePatch,
)
from app.security import AuthUser, CurrentUser, command_limit
from app.services.retention import persist_confirmed, purge_utterance

router = APIRouter()
command = Depends(command_limit)


async def _session_of(user: AuthUser, utterance_id: str) -> LiveSession:
    session_id = registry.session_of(utterance_id) or await pool().fetchval(
        "SELECT session_id FROM utterances WHERE id = $1 AND org_id = $2",
        utterance_id,
        user.org_id,
    )
    if session_id is None:
        raise not_found()
    await session_for(user, session_id)
    return await registry.open(session_id)


@router.patch("/utterances/{utterance_id}", dependencies=[command])
async def patch_utterance(utterance_id: str, body: UtterancePatch, user: CurrentUser) -> Transcript:
    live = await _session_of(user, utterance_id)
    async with live.lock:
        line = live.transcripts.get(utterance_id)
        if line is None:
            raise not_found()
        if body.action == "request_clarification":
            require_role(user, "therapist")
        if (line.speaker == user.role) == (body.action == "request_clarification"):
            raise ApiException(403, "forbidden_role", "Only the speaker can change this line.")
        if line.revision != body.expected_revision:
            raise ApiException(409, "stale_revision", "This line changed. Reload it and try again.")
        if line.state == "retracted":
            raise ApiException(409, "retracted", "This line was taken back.")
        if line.state not in ("settled", "corrected") and body.action != "retract":
            raise ApiException(409, "not_settled", "This line is still being translated.")
        if body.action == "correct" and not body.text:
            raise ApiException(422, "text_required", "Write the corrected line.")

        if body.action == "request_clarification":
            line = line.model_copy(update={"clarification_requested": True})
            live.transcripts[utterance_id] = line
            live.broadcast(TranscriptEvent(transcript=line))
            return line
        if body.action == "retract":
            return await _retract(live, line, user)
        changes: dict[str, object] = {"verification": "confirmed", "clarification_requested": False}
        if body.action == "correct":
            changes |= {"text": body.text, "state": "corrected", "revision": line.revision + 1}
        return await _approve(live, line, line.model_copy(update=changes), user)


async def _approve(
    live: LiveSession, old: Transcript, line: Transcript, user: AuthUser
) -> Transcript:
    uid = line.utterance_id
    # Seal first: provider updates must not change the line while we save it.
    was_sealed = uid in live.sealed
    live.sealed.add(uid)
    context: UtteranceContext | None = None
    try:
        if live.consents[user.id].scopes["transcript_persistence"]:
            if line.speaker == "client":
                context = live.contexts.get(uid)
                if context is None or context.source_revision != line.revision:
                    context = await live.extract(line, local_only=not live.processing_allowed)
            async with pool().acquire() as conn:
                saved = await persist_confirmed(
                    conn, line, context, user, index=live.processing_allowed
                )
            line = line.model_copy(update={"persisted": saved})
            if saved and context:
                items = [i.model_copy(update={"verification": "confirmed"}) for i in context.items]
                context = context.model_copy(update={"items": items})
    except BaseException:
        if not was_sealed:
            live.sealed.discard(uid)
        raise
    live.transcripts[uid] = line
    live.broadcast(TranscriptEvent(transcript=line))
    if line.revision != old.revision:
        live.drop_context(uid)
        if old.persisted:
            registry.withdraw(live.client.id, [uid])
    if context and uid in live.contexts:
        live.refresh_context(context)
    elif context or line.revision != old.revision:
        live.derive(line, context)
    live.broadcast(GraphEvent())
    return line


async def _retract(live: LiveSession, line: Transcript, user: AuthUser) -> Transcript:
    uid = line.utterance_id
    async with pool().acquire() as conn:
        await purge_utterance(conn, live.id, uid, user.id, "utterance.retracted")
    live.sealed.add(uid)
    # The provider may have advanced the line while the purge ran.
    current = live.transcripts.get(uid, line)
    line = current.model_copy(
        update={
            "state": "retracted",
            "verification": "rejected",
            "text": "",
            "revision": current.revision + 1,
            "clarification_requested": False,
            "persisted": False,
        }
    )
    live.transcripts[uid] = line
    live.broadcast(TranscriptEvent(transcript=line))
    live.drop_context(uid)
    registry.withdraw(live.client.id, [uid])
    return line


@router.delete("/utterances/{utterance_id}", status_code=204, dependencies=[command])
async def delete_utterance(utterance_id: str, user: CurrentUser) -> None:
    live = await _session_of(user, utterance_id)
    async with live.lock:
        line = live.transcripts.get(utterance_id)
        if line is None:
            raise not_found()
        if line.speaker != user.role:
            raise ApiException(403, "forbidden_role", "Only the speaker can delete this line.")
        async with pool().acquire() as conn:
            await purge_utterance(conn, live.id, utterance_id, user.id)
        live.sealed.add(utterance_id)
        live.remove_line(utterance_id)
        registry.withdraw(live.client.id, [utterance_id])
