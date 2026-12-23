import asyncio

from fastapi import APIRouter, Depends

from app.access import LOOKUP_S, Reached, session_for
from app.db import pool
from app.errors import log_exception
from app.live import registry
from app.models.contracts import CallBody, RecognitionStart, SessionState
from app.security import CurrentUser, command_limit
from app.services.retention import audit

router = APIRouter(prefix="/sessions/{session_id}/recognition", tags=["recognition"])
command = Depends(command_limit)


@router.post("/start", dependencies=[command])
async def start(session_id: str, user: CurrentUser) -> RecognitionStart:
    await session_for(user, session_id)
    started = await (await registry.open(session_id)).start(user)
    await audit(pool(), user.org_id, user.id, "recognition.started", session_id)
    return started


# No rate limit, and no hard need for the database: stopping must always work.
@router.post("/stop")
async def stop(session_id: str, found: Reached) -> SessionState:
    await found.live.stop(found.user)
    if found.recorded:
        try:
            async with asyncio.timeout(LOOKUP_S):
                await audit(
                    pool(), found.user.org_id, found.user.id, "recognition.stopped", session_id
                )
        except Exception as exc:
            log_exception("stop audit", exc)
    return found.live.view()


@router.post("/call", status_code=204, dependencies=[command])
async def call(session_id: str, body: CallBody, user: CurrentUser) -> None:
    await session_for(user, session_id)
    (await registry.open(session_id)).set_call(user, body.stream_id, body.call_url)
