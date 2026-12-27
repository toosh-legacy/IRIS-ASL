from fastapi import APIRouter

from app.access import Reached
from app.config import get_settings
from app.db import pool
from app.errors import ApiException, log_exception
from app.live import registry
from app.models.contracts import ConsentBody, ConsentEvent, ConsentState, Scope, TranscriptEvent
from app.ratelimit import limiter
from app.services.retention import apply_consent_change

router = APIRouter()


def _not_saved() -> ApiException:
    return ApiException(503, "not_saved", "Your choice could not be saved. Try again.")


@router.post("/sessions/{session_id}/consent")
async def set_consent(session_id: str, body: ConsentBody, found: Reached) -> ConsentState:
    user, live = found.user, found.live
    withdrawing = body.scopes.get("live_processing") is False
    if not withdrawing:  # like a stop, a withdrawal always goes through
        limiter.check("command", user.id, get_settings().commands_per_minute)
    before = live.consents[user.id].scopes
    if withdrawing and before["live_processing"]:
        # Take effect in memory before waiting for any lock or the database.
        live.consents[user.id] = live.consents[user.id].model_copy(
            update={"scopes": {**before, "live_processing": False}}
        )
        await live.stop(user)
    if not found.recorded:
        raise _not_saved()
    async with live.lock:
        # A withdrawal that stopped captions but never reached the database is saved now.
        changes: dict[Scope, bool] = {**body.scopes}
        if not live.consents[user.id].scopes["live_processing"]:
            changes.setdefault("live_processing", False)
        try:
            async with pool().acquire() as conn:
                state, purged = await apply_consent_change(conn, session_id, user, changes)
        except ApiException:
            raise
        except Exception as exc:
            log_exception("consent", exc)
            raise _not_saved() from None
        previous = live.consents[user.id].scopes
        live.consents[user.id] = state
        live.broadcast(ConsentEvent(consents=list(live.consents.values())))
        for uid in purged:
            line = live.transcripts.get(uid)
            if line is None:
                continue
            if live.state == "ended":
                live.remove_line(uid)
            else:
                live.transcripts[uid] = line.model_copy(
                    update={"persisted": False, "verification": "unreviewed"}
                )
                live.broadcast(TranscriptEvent(transcript=live.transcripts[uid]))
        hidden = previous["memory_retrieval"] and not state.scopes["memory_retrieval"]
        switched = previous["memory_retrieval"] != state.scopes["memory_retrieval"]
        if purged or hidden:
            registry.withdraw(live.client.id, purged, session_id if hidden else None)
        if switched:
            live.memory_changed()
    if state.scopes["transcript_persistence"]:
        live.keep()
    return state
