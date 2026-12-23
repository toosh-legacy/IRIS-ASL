from fastapi import APIRouter, Depends

from app.access import session_for
from app.db import pool
from app.live import registry
from app.models.contracts import ConsentBody, ConsentEvent, ConsentState, TranscriptEvent
from app.security import CurrentUser, command_limit
from app.services.retention import apply_consent_change

router = APIRouter()


@router.post("/sessions/{session_id}/consent", dependencies=[Depends(command_limit)])
async def set_consent(session_id: str, body: ConsentBody, user: CurrentUser) -> ConsentState:
    await session_for(user, session_id)
    live = await registry.open(session_id)
    before = live.consents[user.id].scopes
    if body.scopes.get("live_processing") is False and before["live_processing"]:
        # Take effect in memory before waiting for any lock or the database.
        live.consents[user.id] = live.consents[user.id].model_copy(
            update={"scopes": {**before, "live_processing": False}}
        )
        await live.stop(user)
    async with live.lock:
        async with pool().acquire() as conn:
            state, purged = await apply_consent_change(conn, session_id, user, body.scopes)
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
                live.transcripts[uid] = line.model_copy(update={"persisted": False})
                live.broadcast(TranscriptEvent(transcript=live.transcripts[uid]))
        hidden = previous["memory_retrieval"] and not state.scopes["memory_retrieval"]
        if purged or hidden:
            registry.withdraw(live.client.id, purged, session_id if hidden else None)
    return state
