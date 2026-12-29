"""Provider phrase snapshots -> captions. Pure: no clock, no I/O.

A recognizer locks fragments, not sentences. Consecutive phrases of one item form a unit, and a
unit settles once every phrase is locked and a sentence end, or the provider, closes it.
"""

import hashlib
import re

from app.models.contracts import Provider, Role, Transcript, TranscriptState
from app.providers.base import Phrase

_SENTENCE_END = re.compile(r"[.?!…][\"'”’)]*$")
MAX_UNIT_WORDS = 60


class StreamReducer:
    def __init__(
        self,
        session_id: str,
        stream_id: str,
        speaker: Role,
        speaker_name: str,
        provider: Provider,
        offset_ms: int,
    ) -> None:
        self._session_id = session_id
        self._stream_id = stream_id
        self._speaker = speaker
        self._speaker_name = speaker_name
        self._provider = provider
        self._offset_ms = offset_ms
        self._items: dict[str, list[Phrase]] = {}
        self._open: dict[str, Transcript] = {}  # by the key of the unit's first phrase
        self._settled: dict[str, str] = {}  # phrases that can no longer change, and their caption
        self.doubted: set[str] = set()  # captions the provider turned out to be unsure of

    def apply(self, phrases: list[Phrase]) -> list[Transcript]:
        """`phrases` is a full snapshot of each item it mentions. Returns only what changed."""
        snapshot: dict[str, list[Phrase]] = {}
        for phrase in phrases:
            if phrase.text.strip():
                snapshot.setdefault(phrase.key.rpartition(":")[0], []).append(phrase)
        changed: list[Transcript] = []
        for item in list(self._items):
            if snapshot and item not in snapshot:
                # The provider moved on, so nothing more will join this item's last unit.
                changed += self._reduce(item, self._items.pop(item), ended=True)
        for item, current in snapshot.items():
            self._items[item] = current
            # The score comes with the end of the item, after its first captions have settled.
            self.doubted |= {
                self._settled[p.key] for p in current if p.unsure and p.key in self._settled
            }
            changed += self._reduce(item, current, ended=False)
        return changed

    def close(self) -> list[Transcript]:
        """The stream stopped: settle locked units, withdraw words that never locked."""
        changed: list[Transcript] = []
        for item, phrases in self._items.items():
            changed += self._reduce(item, phrases, ended=True)
        self._items.clear()
        for key in list(self._open):
            changed.append(self._retract(key))
        return changed

    def _reduce(self, item: str, phrases: list[Phrase], ended: bool) -> list[Transcript]:
        changed: list[Transcript] = []
        seen: set[str] = set()
        for unit, closed in _units([p for p in phrases if p.key not in self._settled]):
            key = unit[0].key
            seen.add(key)
            locked = all(p.status == "final" for p in unit)
            state: TranscriptState = "provisional"
            if locked:
                state = "settled" if closed or ended else "finalizing"
            elif all(p.status != "tentative" for p in unit):
                state = "finalizing"
            if update := self._upsert(key, unit, state):
                changed.append(update)
            if state == "settled":
                self._settled.update((p.key, self._utterance_id(key)) for p in unit)
                self._open.pop(key, None)
        for key in [k for k in self._open if k.rpartition(":")[0] == item and k not in seen]:
            changed.append(self._retract(key))
        return changed

    def _upsert(self, key: str, unit: list[Phrase], state: TranscriptState) -> Transcript | None:
        previous = self._open.get(key)
        start = self._offset_ms + unit[0].start_ms
        current = Transcript(
            session_id=self._session_id,
            stream_id=self._stream_id,
            utterance_id=self._utterance_id(key),
            revision=previous.revision if previous else 1,
            speaker=self._speaker,
            speaker_name=self._speaker_name,
            source_language="ase" if self._speaker == "client" else "en",
            t_start_ms=start,
            t_end_ms=max(start, self._offset_ms + unit[-1].end_ms),
            text=" ".join(p.text.strip() for p in unit),
            state=state,
            provider=self._provider,
            unsure=any(p.unsure for p in unit),
        )
        if current == previous:
            return None
        if previous:
            current.revision = previous.revision + 1
        self._open[key] = current
        return current

    def _retract(self, key: str) -> Transcript:
        last = self._open.pop(key)
        return last.model_copy(update={"state": "retracted", "revision": last.revision + 1})

    def _utterance_id(self, key: str) -> str:
        digest = hashlib.sha256(f"{self._stream_id}\0{key}".encode()).hexdigest()
        return f"utt_{digest[:24]}"


def _units(phrases: list[Phrase]) -> list[tuple[list[Phrase], bool]]:
    """Split only after locked phrases, so units do not flap while words are still moving."""
    units: list[tuple[list[Phrase], bool]] = []
    current: list[Phrase] = []
    words = 0
    for phrase in phrases:
        current.append(phrase)
        words += len(phrase.text.split())
        ends = phrase.closes or _SENTENCE_END.search(phrase.text) or words >= MAX_UNIT_WORDS
        if phrase.status == "final" and ends:
            units.append((current, True))
            current, words = [], 0
    if current:
        units.append((current, False))
    return units
