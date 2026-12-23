"""Simulated recognition: plays fixtures/conversation.json. Typed text, never provider output."""

import asyncio
import json
from functools import cache
from pathlib import Path
from typing import Any

from app.models.contracts import Role
from app.providers.base import Emit, Phrase, ProviderUpdate

FIXTURE = Path(__file__).parents[4] / "fixtures" / "conversation.json"
FIRST_DELAY_S = 1.0
GAP_S = 3.5
STEP_S = 1.1
SECONDS_PER_WORD = 0.1
MIN_TURN_S = 4.0


@cache
def script() -> dict[str, Any]:
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


def pace(turn: dict[str, Any]) -> tuple[float, float]:
    """Seconds per partial and seconds for the whole turn, at speed 1."""
    reading = SECONDS_PER_WORD * len(turn["text"].split())
    steps = len(turn["partials"]) + 1
    step = max(STEP_S, (MIN_TURN_S - reading) / steps)
    return step, step * steps + reading


class _Conversation:
    """What has been played in one session, shared by its two streams."""

    def __init__(self) -> None:
        self.played: set[str] = set()
        self.running: dict[Role, FixtureStream] = {}
        self.floor = asyncio.Lock()
        self.changed = asyncio.Event()
        self.last_end = float("-inf")

    def notify(self) -> None:
        self.changed.set()
        self.changed = asyncio.Event()

    def next_turn(self, role: Role) -> dict[str, Any] | None:
        turns = script()["turns"]
        return next(
            (t for t in turns if t["speaker"] == role and t["key"] not in self.played), None
        )

    def blocked(self, turn: dict[str, Any]) -> bool:
        """An earlier turn waits only for a speaker whose stream is running."""
        for earlier in script()["turns"]:
            if earlier is turn:
                return False
            if earlier["key"] not in self.played and earlier["speaker"] in self.running:
                return True
        return False


_conversations: dict[str, _Conversation] = {}


def forget_session(session_id: str) -> None:
    _conversations.pop(session_id, None)


class FixtureStream:
    def __init__(self, emit: Emit, speed: float) -> None:
        self._emit = emit
        self._speed = max(speed, 0.01)
        self._task: asyncio.Task[None] | None = None
        self._began = asyncio.get_running_loop().time()

    async def stop(self) -> None:
        task = self._task
        if task and task is not asyncio.current_task() and not task.done():
            task.cancel()
            await asyncio.wait([task])

    async def sleep(self, seconds: float) -> None:
        await asyncio.sleep(max(0.0, seconds) / self._speed)

    def now(self) -> float:
        """Seconds of script time since this stream started."""
        return (asyncio.get_running_loop().time() - self._began) * self._speed

    async def say(self, key: str, turn: dict[str, Any]) -> None:
        text = turn["text"]
        step, total = pace(turn)
        start = int(self.now() * 1000)

        async def phrase(words: str, status: Any, closes: bool = False) -> None:
            end = max(start, int(self.now() * 1000))
            await self._emit(
                ProviderUpdate(phrases=[Phrase(f"{key}:0", words, start, end, status, closes)])
            )

        for partial in turn["partials"]:
            await phrase(partial, "tentative")
            await self.sleep(step)
        await phrase(text, "tentative")
        await self.sleep(total - step * (len(turn["partials"]) + 0.5))
        await phrase(text, "finalizing")
        await self.sleep(step / 2)
        await phrase(text, "final", closes=True)


def start(session_id: str, role: Role, emit: Emit, speed: float) -> FixtureStream:
    talk = _conversations.setdefault(session_id, _Conversation())
    stream = FixtureStream(emit, speed)
    talk.running[role] = stream
    stream._task = asyncio.create_task(_play(talk, stream, role, emit))

    # A callback, not a finally block: a task cancelled before its first step never runs its body.
    def leave(_: asyncio.Task[None]) -> None:
        if talk.running.get(role) is stream:
            del talk.running[role]
        talk.notify()

    stream._task.add_done_callback(leave)
    return stream


async def _play(talk: _Conversation, stream: FixtureStream, role: Role, emit: Emit) -> None:
    loop = asyncio.get_running_loop()
    await emit(ProviderUpdate(state="active"))
    await stream.sleep(FIRST_DELAY_S)
    while turn := talk.next_turn(role):
        if talk.blocked(turn):
            await talk.changed.wait()
            continue
        async with talk.floor:
            await stream.sleep(GAP_S - (loop.time() - talk.last_end) * stream._speed)
            if talk.blocked(turn):
                continue
            if role == "client":
                await emit(ProviderUpdate(activity="signing"))
            await stream.say(turn["key"], turn)
            talk.played.add(turn["key"])
            talk.last_end = loop.time()
            if role == "client":
                await emit(ProviderUpdate(activity="idle"))
        talk.notify()
    await emit(ProviderUpdate(state="idle", code="script_finished"))


def start_query(emit: Emit, speed: float) -> FixtureStream:
    stream = FixtureStream(emit, speed)

    async def play() -> None:
        await stream.sleep(FIRST_DELAY_S)
        await stream.say("query", script()["query"])

    stream._task = asyncio.create_task(play())
    return stream
