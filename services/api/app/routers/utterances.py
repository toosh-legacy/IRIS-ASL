from fastapi import APIRouter, Depends

from app.access import session_for
from app.db import pool
from app.errors import ApiException, not_found
from app.live import LiveSession, registry
from app.models.contracts import Transcript, TranscriptEvent, UtterancePatch
from app.security import AuthUser, CurrentUser, command_limit
from app.services.retention import purge_utterance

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
        if line.speaker != user.role:
            raise ApiException(403, "forbidden_role", "Only the speaker can change this line.")
        if line.revision != body.expected_revision:
            raise ApiException(409, "stale_revision", "This line changed. Reload it and try again.")
        if line.state == "retracted":
            raise ApiException(409, "retracted", "This line was taken back.")
        if line.state not in ("settled", "corrected") and body.action != "retract":
            raise ApiException(409, "not_settled", "This line is still being translated.")
        if body.action == "correct" and not body.text:
            raise ApiException(422, "text_required", "Write the corrected line.")

        if body.action == "retract":
            return await _retract(live, line, user)
        changes = {
            "verification": "confirmed",
            "text": body.text,
            "state": "corrected",
            "revision": line.revision + 1,
        }
        return await live.save(line, line.model_copy(update=changes), user.id)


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
