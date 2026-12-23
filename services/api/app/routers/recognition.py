from fastapi import APIRouter, Depends

from app.access import session_for
from app.db import pool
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


# No rate limit: stopping must always work.
@router.post("/stop")
async def stop(session_id: str, user: CurrentUser) -> SessionState:
    await session_for(user, session_id)
    live = await registry.open(session_id)
    await live.stop(user)
    await audit(pool(), user.org_id, user.id, "recognition.stopped", session_id)
    return live.view()


@router.post("/call", status_code=204, dependencies=[command])
async def call(session_id: str, body: CallBody, user: CurrentUser) -> None:
    await session_for(user, session_id)
    (await registry.open(session_id)).set_call(user, body.stream_id, body.call_url)
