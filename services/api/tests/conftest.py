"""Shared fixtures: the real app, in process, on a throwaway database per worker."""

import asyncio
import contextlib
import json
import os
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

os.environ.update(
    APP_MODE="fixture",
    AUTH_MODE="demo",
    SECRET_KEY="test-secret-key-that-is-long-enough-000",
    FRONTEND_ORIGIN="http://localhost:3000",
    DEMO_DATA="small",
    FIXTURE_SPEED="100",
    DB_POOL_SIZE="4",
    DEMO_LAUNCH_PER_MINUTE="100000",
    COMMANDS_PER_MINUTE="100000",
    SIGN_SPEAK_API_KEY="",
    STT_PROVIDER="",
    LLM_PROVIDER="off",  # a key in .env must never be spent by a test
    EMBEDDING_PROVIDER="words",
)

import asyncpg
import httpx
import pytest

from app import db, providers
from app.live import LiveSession, registry
from app.main import app
from app.providers import Phrase, ProviderUpdate, budget
from app.ratelimit import limiter

ORIGIN = "http://localhost:3000"


@pytest.fixture(scope="session", autouse=True)
async def running_app() -> AsyncIterator[None]:
    from app.config import get_settings

    worker = os.environ.get("PYTEST_XDIST_WORKER", "main")
    name = f"signmind_test_{worker}_{os.getpid()}"
    url = await db.embedded_url(name)
    get_settings().database_url = url
    try:
        async with app.router.lifespan_context(app):
            yield
    finally:
        admin = await asyncpg.connect(url.rsplit("/", 1)[0] + "/postgres")
        await admin.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
        await admin.close()


@pytest.fixture(autouse=True)
def nobody_stands_in(request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch) -> None:
    """Tests decide who speaks. The ones marked `simulation` get the demo's stand-in too."""

    async def absent(*_: Any) -> None:
        pass

    if not request.node.get_closest_marker("simulation"):
        monkeypatch.setattr(LiveSession, "_stand_in", absent)


@pytest.fixture(autouse=True)
def own_ledger(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(budget, "LEDGER", tmp_path / "spend.sqlite")


@pytest.fixture(autouse=True)
def fresh_limits() -> None:
    limiter.reset()


@pytest.fixture(scope="session")
async def http(running_app: None) -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test/api") as client:
        yield client


class Socket:
    """Minimal in-process WebSocket client speaking ASGI, on the same loop as the app."""

    def __init__(self, path: str, origin: str | None = ORIGIN):
        self._to_app: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        self._from_app: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        self.events: list[dict[str, Any]] = []
        self.close_code: int | None = None
        headers = [(b"origin", origin.encode())] if origin else []
        scope = {
            "type": "websocket",
            "asgi": {"version": "3.0"},
            "http_version": "1.1",
            "scheme": "ws",
            "path": f"/api{path}",
            "raw_path": f"/api{path}".encode(),
            "root_path": "",
            "query_string": b"",
            "headers": headers,
            "subprotocols": [],
            "client": ("test", 1),
            "server": ("test", 80),
        }
        self._to_app.put_nowait({"type": "websocket.connect"})
        self._task = asyncio.create_task(app(scope, self._to_app.get, self._from_app.put))

    async def send(self, frame: Any) -> None:
        text = frame if isinstance(frame, str) else json.dumps(frame)
        self._to_app.put_nowait({"type": "websocket.receive", "text": text})

    async def next(self, wait: float = 5) -> dict[str, Any] | None:
        """The next event, or None once the server closed the socket."""
        while True:
            message = await asyncio.wait_for(self._from_app.get(), wait)
            if message["type"] == "websocket.send":
                event = json.loads(message["text"])
                self.events.append(event)
                return event
            if message["type"] == "websocket.close":
                self.close_code = message["code"]
                return None

    async def until(self, kind: str, wait: float = 5, **match: Any) -> dict[str, Any]:
        async with asyncio.timeout(wait):
            while True:
                event = await self.next(wait)
                assert event is not None, f"closed with {self.close_code} before {kind}"
                if event["type"] == kind and all(event.get(k) == v for k, v in match.items()):
                    return event

    async def drain(self, quiet: float = 0.15) -> list[dict[str, Any]]:
        """Everything that arrives until the socket has been silent for a moment."""
        seen = []
        with contextlib.suppress(TimeoutError):
            while (event := await self.next(quiet)) is not None:
                seen.append(event)
        return seen

    async def closed(self, wait: float = 5) -> int | None:
        async with asyncio.timeout(wait):
            while await self.next(wait) is not None:
                pass
        return self.close_code

    async def close(self) -> None:
        self._to_app.put_nowait({"type": "websocket.disconnect", "code": 1000})
        with contextlib.suppress(Exception):
            await asyncio.wait_for(self._task, 5)


@dataclass
class Actor:
    http: httpx.AsyncClient
    token: str
    user: dict[str, Any]
    session_id: str
    sockets: list[Socket] = field(default_factory=list)

    async def call(self, method: str, path: str, body: Any = None) -> httpx.Response:
        return await self.http.request(
            method, path, json=body, headers={"Authorization": f"Bearer {self.token}"}
        )

    async def get(self, path: str) -> httpx.Response:
        return await self.call("GET", path)

    async def post(self, path: str, body: Any = None) -> httpx.Response:
        return await self.call("POST", path, {} if body is None else body)

    async def patch(self, path: str, body: Any) -> httpx.Response:
        return await self.call("PATCH", path, body)

    async def delete(self, path: str) -> httpx.Response:
        return await self.call("DELETE", path)

    async def consent(self, **scopes: bool) -> dict[str, Any]:
        response = await self.post(f"/sessions/{self.session_id}/consent", {"scopes": scopes})
        assert response.status_code == 200, response.text
        return response.json()

    async def act(
        self, line: dict[str, Any], action: str, text: str | None = None
    ) -> httpx.Response:
        body = {"action": action, "expected_revision": line["revision"]}
        if text is not None:
            body["text"] = text
        return await self.patch(f"/utterances/{line['utterance_id']}", body)

    async def connect(self, session_id: str | None = None) -> Socket:
        """An authenticated socket, already past its snapshot."""
        socket = Socket(f"/sessions/{session_id or self.session_id}/events")
        self.sockets.append(socket)
        await socket.send({"type": "auth", "token": self.token})
        await socket.until("snapshot")
        return socket


@dataclass
class Demo:
    session_id: str
    client_id: str
    therapist: Actor
    client: Actor

    @property
    def live(self) -> LiveSession:
        live = registry.get(self.session_id)
        assert live is not None
        return live


async def settled(live: LiveSession) -> None:
    """Every line read, and saved where its speaker allows it."""
    async with asyncio.timeout(5):
        while live.jobs or live.saves:
            await asyncio.sleep(0.005)


@pytest.fixture
async def launch(http: httpx.AsyncClient) -> AsyncIterator[Callable[[], Awaitable[Demo]]]:
    demos: list[Demo] = []

    async def start() -> Demo:
        response = await http.post("/demo/launch", json={})
        assert response.status_code == 200, response.text
        data = response.json()
        actors = {
            role: Actor(http, data[role]["token"], data[role]["user"], data["session_id"])
            for role in ("therapist", "client")
        }
        demos.append(Demo(data["session_id"], data["client_id"], **actors))
        return demos[-1]

    yield start
    for demo in demos:
        for socket in demo.therapist.sockets + demo.client.sockets:
            await socket.close()
        await registry.evict(demo.session_id)


@pytest.fixture
async def demo(launch: Callable[[], Awaitable[Demo]]) -> Demo:
    return await launch()


class FakeProvider:
    """Replaces the recognizer. Tests decide exactly when phrases arrive."""

    def __init__(self) -> None:
        self.emits: dict[str, Any] = {}
        self.latest: dict[str, str] = {}
        self.stopped: list[str] = []
        self.calls: list[str] = []
        self.clock = 0
        self.gate: asyncio.Event | None = None
        self.error: Exception | None = None

    async def start(self, role: str, stream_id: str, emit: Any, *, session_id: str) -> Any:
        self.emits[stream_id] = emit
        self.latest[role] = stream_id
        if self.gate:
            await self.gate.wait()
        if self.error:
            raise self.error
        fake = self

        class Handle:
            async def stop(self) -> None:
                if stream_id not in fake.stopped:
                    fake.stopped.append(stream_id)

            def set_call(self, call_url: str) -> None:
                if not call_url.startswith("https://provider.test/"):
                    raise ValueError
                fake.calls.append(call_url)

        return Handle(), None

    async def say(
        self, role: str, text: str, key: str = "", final: bool = True, stream: str = ""
    ) -> None:
        self.clock += 1000
        phrase = Phrase(
            key=f"{key or f'i{self.clock}'}:0",
            text=text,
            start_ms=self.clock,
            end_ms=self.clock + 900,
            status="final" if final else "tentative",
            closes=final,
        )
        await self.emits[stream or self.latest[role]](ProviderUpdate(phrases=[phrase]))


@pytest.fixture
def provider(monkeypatch: pytest.MonkeyPatch) -> FakeProvider:
    fake = FakeProvider()
    monkeypatch.setattr(providers, "start_stream", fake.start)
    return fake
