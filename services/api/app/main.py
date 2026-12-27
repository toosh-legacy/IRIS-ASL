import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app import db
from app.config import get_settings
from app.errors import error_response, install_error_handlers, log_exception
from app.live import registry
from app.providers import meaning
from app.routers import (
    annotations,
    auth,
    consent,
    demo,
    events,
    invites,
    memory,
    portal,
    recognition,
    reminders,
    sessions,
    story,
    utterances,
)

MAX_BODY_BYTES = 512 * 1024
SWEEP_INTERVAL_S = 60
SECURITY_HEADERS = [
    (b"cache-control", b"no-store"),
    (b"content-security-policy", b"default-src 'none'; frame-ancestors 'none'"),
    (b"referrer-policy", b"no-referrer"),
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"DENY"),
]


class Guard:
    """Bounds request bodies, adds security headers and turns crashes into a plain ApiError."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = False

        async def guarded_send(message: Message) -> None:
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
                message["headers"] = [*message.get("headers", []), *SECURITY_HEADERS]
            await send(message)

        if "\0" in scope["path"] or b"%00" in scope["query_string"]:
            await error_response(404, "not_found", "Not found.")(scope, receive, guarded_send)
            return
        body = bytearray()
        more = True
        while more:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            body += message.get("body", b"")
            more = message.get("more_body", False)
            if len(body) > MAX_BODY_BYTES:
                response = error_response(413, "too_large", "The request is too large.")
                await response(scope, receive, guarded_send)
                return
        # PostgreSQL text cannot hold NUL. JSON can only spell it as an escape. A raw NUL byte means
        # UTF-16 or UTF-32, which the JSON parser would accept and which would hide the escape.
        if b"\\u0000" in body or b"\0" in body:
            response = error_response(422, "invalid_request", "The request is not valid.")
            await response(scope, receive, guarded_send)
            return
        replayed = False

        async def replay() -> Message:
            nonlocal replayed
            if replayed:
                return await receive()
            replayed = True
            return {"type": "http.request", "body": bytes(body), "more_body": False}

        try:
            await self.app(scope, replay, guarded_send)
        except Exception as exc:
            log_exception("request", exc)
            if started:
                raise ConnectionAbortedError from None
            response = error_response(500, "internal_error", "Something went wrong. Try again.")
            await response(scope, receive, guarded_send)


async def _sweep_forever() -> None:
    while True:
        try:
            await registry.sweep()
        except Exception as exc:
            log_exception("sweep", exc)
        await asyncio.sleep(SWEEP_INTERVAL_S)


@contextlib.asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    url = settings.database_url or await db.embedded_url()
    pool = await db.open_pool(url, settings.db_pool_size)
    try:
        async with pool.acquire() as conn:
            await db.migrate(conn)
        sweeper = asyncio.create_task(_sweep_forever())
        # Loading takes a second or two; better now than during the first caption.
        warming = asyncio.create_task(asyncio.to_thread(meaning.vectors, ["ready"]))
        yield
        sweeper.cancel()
        await warming
        with contextlib.suppress(asyncio.CancelledError):
            await sweeper
        await registry.close()
    finally:
        await db.close_pool()


def create_app() -> FastAPI:
    logging.getLogger("signmind").setLevel(logging.INFO)
    app = FastAPI(title="SignMind API", lifespan=lifespan, docs_url=None, redoc_url=None)
    install_error_handlers(app)
    app.add_middleware(Guard)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=get_settings().origins,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
        max_age=600,
    )
    for module in (
        auth,
        demo,
        sessions,
        story,
        consent,
        recognition,
        utterances,
        annotations,
        memory,
        portal,
        reminders,
        events,
        invites,
    ):
        app.include_router(module.router, prefix="/api")
    return app


app = create_app()
