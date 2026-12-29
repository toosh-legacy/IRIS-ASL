"""Provider-neutral types. Nothing outside app/providers knows Sign-Speak's wire shapes."""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Literal, Protocol

from app.models.contracts import ProcessingState


@dataclass(frozen=True)
class Phrase:
    """One normalized provider segment. A snapshot lists every phrase of its item, in order."""

    key: str  # "<item>:<position>", stable while the phrase's text and boundaries are revised
    text: str
    start_ms: int  # relative to the stream start
    end_ms: int
    status: Literal["tentative", "finalizing", "final"]
    closes: bool = False  # the provider ended the utterance after this phrase
    unsure: bool = False  # the provider scored its own final text low


@dataclass(frozen=True)
class ProviderUpdate:
    """None means unchanged."""

    phrases: list[Phrase] | None = None
    activity: Literal["signing", "idle"] | None = None
    state: ProcessingState | None = None
    code: str | None = None
    message: str | None = None


Emit = Callable[[ProviderUpdate], Awaitable[None]]


class StreamHandle(Protocol):
    async def stop(self) -> None:
        """Idempotent. Hangs up the provider side."""


class ProviderError(Exception):
    """`message` is safe to show: it never carries provider text, ids or keys."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(code)
        self.code = code
        self.message = message
