"""Simulated recognition: plays fixtures/conversation.json. Typed text, never provider output."""

import asyncio
import json
from functools import cache
from pathlib import Path
from typing import Any

from app.models.contracts import Role
from app.providers.base import Emit, Phrase, ProviderUpdate

FIXTURE = Path(__file__).parents[4] / "fixtures" / "conversation.json"
# The pace of a real conversation: words arrive one by one, with a breath between turns.
FIRST_DELAY_S = 1.5
WORD_S = 0.4
SETTLE_S = 0.6
GAP_S = 1.2
ANSWER_GAP_S = 2.2


@cache
def script() -> dict[str, Any]:
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


class _Conversation:
    """What has been played in one session, shared by its two streams."""

    def __init__(self) -> None:
        self.played: set[str] = set()
        self.running: dict[Role, FixtureStream] = {}
        self.floor = asyncio.Lock()
        self.changed = asyncio.Event()
        self.last_end = float("-inf")
        self.last_speaker: Role | None = None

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
        words = turn["text"].split()
        start = int(self.now() * 1000)

        async def phrase(text: str, status: Any, closes: bool = False) -> None:
            end = max(start, int(self.now() * 1000))
            await self._emit(
                ProviderUpdate(phrases=[Phrase(f"{key}:0", text, start, end, status, closes)])
            )

        for count in range(1, len(words) + 1):
            await phrase(" ".join(words[:count]), "tentative")
            await self.sleep(WORD_S)
        await phrase(turn["text"], "finalizing")
        await self.sleep(SETTLE_S)
        await phrase(turn["text"], "final", closes=True)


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
            gap = GAP_S if talk.last_speaker == role else ANSWER_GAP_S
            await stream.sleep(gap - (loop.time() - talk.last_end) * stream._speed)
            if talk.blocked(turn):
                continue
            if role == "client":
                await emit(ProviderUpdate(activity="signing"))
            await stream.say(turn["key"], turn)
            talk.played.add(turn["key"])
            talk.last_end = loop.time()
            talk.last_speaker = role
            if role == "client":
                await emit(ProviderUpdate(activity="idle"))
        talk.notify()
    await emit(ProviderUpdate(state="idle", code="script_finished"))
