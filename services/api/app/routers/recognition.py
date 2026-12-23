import asyncio
from typing import Annotated

from fastapi import APIRouter, Depends, Header

from app.access import session_for
from app.db import pool
from app.errors import ApiException, log_exception
from app.live import LiveSession, registry
from app.models.contracts import CallBody, RecognitionStart, SessionState
from app.security import AuthUser, CurrentUser, command_limit, read_token, require_user
from app.services.retention import audit

router = APIRouter(prefix="/sessions/{session_id}/recognition", tags=["recognition"])
command = Depends(command_limit)
STOP_DATABASE_S = 1.0  # how long captions may run on while a stop waits for the database


@router.post("/start", dependencies=[command])
async def start(session_id: str, user: CurrentUser) -> RecognitionStart:
    await session_for(user, session_id)
    started = await (await registry.open(session_id)).start(user)
    await audit(pool(), user.org_id, user.id, "recognition.started", session_id)
    return started


def _from_memory(session_id: str, authorization: str) -> tuple[AuthUser, LiveSession] | None:
    """A signed-in member of a session that is live in this process."""
    claims = read_token(authorization.partition(" ")[2].strip())
    live = registry.get(session_id)
    member = live.members.get(claims[0]) if live and claims else None
    if live is None or member is None:
        return None
    return AuthUser(member.user_id, live.org_id, member.display_name, member.role), live


# No rate limit, and no hard need for the database: stopping must always work.
@router.post("/stop")
async def stop(session_id: str, authorization: Annotated[str, Header()] = "") -> SessionState:
    try:
        async with asyncio.timeout(STOP_DATABASE_S):
            user = await require_user(authorization)
            await session_for(user, session_id)
            live = await registry.open(session_id)
    except ApiException:
        raise
    except Exception as exc:
        found = _from_memory(session_id, authorization)
        if found is None:
            raise
        log_exception("stop lookup", exc)
        user, live = found
        await live.stop(user)
        return live.view()  # no audit row: the database just failed
    await live.stop(user)
    try:
        async with asyncio.timeout(STOP_DATABASE_S):
            await audit(pool(), user.org_id, user.id, "recognition.stopped", session_id)
    except Exception as exc:
        log_exception("stop audit", exc)
    return live.view()


@router.post("/call", status_code=204, dependencies=[command])
async def call(session_id: str, body: CallBody, user: CurrentUser) -> None:
    await session_for(user, session_id)
    (await registry.open(session_id)).set_call(user, body.stream_id, body.call_url)
