"""Signed search queries. Memory only: never an utterance, never logged, gone in minutes.

In live mode the words never reach the server before the person submits the search: the browser
reads them from its own provider call, and hangs that call up itself."""

import asyncio
from dataclasses import dataclass, field

from app import providers
from app.models.contracts import LiveCredentials, QueryCapture
from app.providers import Phrase, ProviderUpdate, StreamHandle
from app.security import new_id

TTL_S = 300.0


@dataclass
class Capture:
    id: str
    owner_id: str
    client_id: str
    items: dict[str, list[Phrase]] = field(default_factory=dict)
    settled: bool = False
    handle: StreamHandle | None = None
    expiry: asyncio.TimerHandle | None = None

    async def receive(self, update: ProviderUpdate) -> None:
        if self.settled or not update.phrases:
            return
        snapshot: dict[str, list[Phrase]] = {}
        for phrase in update.phrases:
            snapshot.setdefault(phrase.key.rpartition(":")[0], []).append(phrase)
        self.items |= snapshot
        phrases = [p for item in self.items.values() for p in item]
        self.settled = all(p.status == "final" for p in phrases) and phrases[-1].closes

    def view(self) -> QueryCapture:
        text = " ".join(p.text for item in self.items.values() for p in item)
        return QueryCapture(
            capture_id=self.id, state="settled" if self.settled else "provisional", text=text[:500]
        )


_captures: dict[str, Capture] = {}
_stopping: set[asyncio.Task[None]] = set()


async def start(owner_id: str, client_id: str) -> tuple[Capture, LiveCredentials | None]:
    """One capture per person: a new one replaces the last."""
    capture = Capture(new_id("cap"), owner_id, client_id)
    capture.handle, credentials = await providers.start_query(capture.id, capture.receive)
    for old in [c for c in _captures.values() if c.owner_id == owner_id]:
        discard(old)
    _captures[capture.id] = capture
    capture.expiry = asyncio.get_running_loop().call_later(TTL_S, discard, capture)
    return capture, credentials


def get(capture_id: str, owner_id: str, client_id: str) -> Capture | None:
    capture = _captures.get(capture_id)
    if capture and capture.owner_id == owner_id and capture.client_id == client_id:
        return capture
    return None


def discard(capture: Capture) -> None:
    _captures.pop(capture.id, None)
    if capture.expiry:
        capture.expiry.cancel()
    capture.items.clear()
    capture.settled = True  # late provider events are ignored
    if capture.handle:
        task = asyncio.create_task(capture.handle.stop())
        _stopping.add(task)
        task.add_done_callback(_stopping.discard)
