import asyncio
import contextlib
import json
import time

from fastapi import APIRouter, WebSocket
from pydantic import TypeAdapter, ValidationError
from starlette.websockets import WebSocketDisconnect

from app import providers
from app.access import session_for
from app.config import get_settings
from app.errors import ApiException, log_exception
from app.live import Connection, LiveSession, registry
from app.models.contracts import (
    AuthFrame,
    ClientEvent,
    ErrorEvent,
    PongEvent,
    ProviderEventFrame,
    ProviderFailedFrame,
    Role,
    SignalEvent,
    SignalFrame,
)
from app.security import AuthUser, user_from_token

AUTH_TIMEOUT_S = 5.0
MAX_FRAME_BYTES = 64 * 1024
MAX_FRAMES_PER_S = 40

frames: TypeAdapter[ClientEvent] = TypeAdapter(ClientEvent)
router = APIRouter()


class CloseSocket(Exception):
    def __init__(self, code: int):
        self.code = code


async def _receive(ws: WebSocket) -> str:
    message = await ws.receive()
    if message["type"] == "websocket.disconnect":
        raise WebSocketDisconnect(message.get("code") or 1005)
    text = message.get("text")
    if text is None:
        raise CloseSocket(1003)
    if len(text) > MAX_FRAME_BYTES or len(text.encode("utf-8", "replace")) > MAX_FRAME_BYTES:
        raise CloseSocket(1009)
    return str(text)


async def _authenticate(ws: WebSocket, session_id: str) -> tuple[AuthUser, int]:
    try:
        async with asyncio.timeout(AUTH_TIMEOUT_S):
            frame = AuthFrame.model_validate_json(await _receive(ws))
    except (TimeoutError, ValidationError):
        raise CloseSocket(4401) from None
    if "\0" in session_id:
        raise CloseSocket(4404)
    # A slow database is our fault: it ends in 1011, which browsers retry, not in a sign-out.
    async with asyncio.timeout(AUTH_TIMEOUT_S):
        found = await user_from_token(frame.token)
        if found is None:
            raise CloseSocket(4401)
        try:
            await session_for(found[0], session_id)
        except ApiException:
            raise CloseSocket(4404) from None
    return found


@router.websocket("/sessions/{session_id}/events")
async def events(ws: WebSocket, session_id: str) -> None:
    await ws.accept()
    code = 1000
    try:
        # Browsers always send Origin. Clients without one still need a bearer token.
        origin = ws.headers.get("origin")
        if origin is not None and origin.rstrip("/") not in get_settings().origins:
            raise CloseSocket(4403)
        user, expiry = await _authenticate(ws, session_id)
        code = await _serve(ws, await registry.open(session_id), user, expiry)
    except CloseSocket as exc:
        code = exc.code
    except WebSocketDisconnect:
        return
    except Exception as exc:
        log_exception("websocket", exc)
        code = 1011
    with contextlib.suppress(RuntimeError, WebSocketDisconnect):
        await ws.close(code)


async def _serve(ws: WebSocket, live: LiveSession, user: AuthUser, expiry: int) -> int:
    connection = Connection(ws, user)
    live.connect(connection)
    tasks = {
        asyncio.create_task(connection.pump()),
        asyncio.create_task(_read(ws, live, connection)),
        asyncio.create_task(connection.closed.wait()),
    }
    try:
        done, _ = await asyncio.wait(
            tasks, timeout=max(0, expiry - time.time()), return_when=asyncio.FIRST_COMPLETED
        )
        if not done:
            return 4401
        if connection.close_code is not None:
            return connection.close_code
        for task in done:
            task.result()
        return 1000
    finally:
        live.disconnect(connection)
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


async def _read(ws: WebSocket, live: LiveSession, connection: Connection) -> None:
    window, count = time.monotonic(), 0
    while True:
        text = await _receive(ws)
        now = time.monotonic()
        if now - window >= 1:
            window, count = now, 0
        count += 1
        if count > MAX_FRAMES_PER_S:
            raise CloseSocket(1008)
        try:
            frame = frames.validate_python(json.loads(text))
        except (ValueError, RecursionError):
            _refuse(live, connection, "invalid_frame", "That message was not understood.")
            continue
        _handle(live, connection, frame)


def _refuse(live: LiveSession, connection: Connection, code: str, message: str) -> None:
    live.broadcast(ErrorEvent(code=code, message=message), only=connection)


def _handle(live: LiveSession, connection: Connection, frame: ClientEvent) -> None:
    user = connection.user
    if isinstance(frame, SignalFrame):
        other: Role = "client" if user.role == "therapist" else "therapist"
        event = SignalEvent.model_validate({"from": user.role, "payload": frame.payload})
        live.broadcast(event, roles=(other,))
    elif isinstance(frame, ProviderEventFrame | ProviderFailedFrame):
        # Late frames after a stop are normal, so a stale stream id is dropped without a reply.
        stream = live.owned_stream(user, frame.stream_id)
        if stream is None:
            return
        # A simulated stream has no captions to relay, but its owner can still leave.
        if isinstance(frame, ProviderFailedFrame):
            live.fail_stream(stream, frame.code)
            return
        if live.mode != "live":
            return
        try:
            update = providers.parse_browser_event(stream.role, stream.id, frame.event)
        except Exception as exc:
            log_exception("provider event", exc)
            return
        if update is not None:
            live.apply_update(stream, update)
    elif isinstance(frame, AuthFrame):
        _refuse(live, connection, "already_authenticated", "This connection is signed in.")
    else:
        live.broadcast(PongEvent(), only=connection)
