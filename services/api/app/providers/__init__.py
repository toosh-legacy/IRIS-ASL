from typing import Any

from app.config import get_settings
from app.models.contracts import LiveCredentials, Role
from app.providers import fixture, iris
from app.providers.base import (
    Emit,
    Phrase,
    ProviderError,
    ProviderUpdate,
    StreamHandle,
)

__all__ = [
    "Emit",
    "Phrase",
    "ProviderError",
    "ProviderUpdate",
    "StreamHandle",
    "forget_session",
    "parse_browser_event",
    "start_query",
    "start_stream",
]


async def start_stream(
    role: Role, stream_id: str, emit: Emit, *, session_id: str
) -> tuple[StreamHandle, LiveCredentials | None]:
    settings = get_settings()
    if settings.app_mode == "live":
        return await iris.start(settings, "slr" if role == "client" else "asr", stream_id)
    return fixture.start(session_id, role, emit, settings.fixture_speed), None


async def start_query(stream_id: str, emit: Emit) -> tuple[StreamHandle, LiveCredentials | None]:
    """Recognize one signed search query. Its text never becomes an utterance."""
    settings = get_settings()
    if settings.app_mode == "live":
        return await iris.start(settings, "slr", stream_id)
    return fixture.start_query(emit, settings.fixture_speed), None


def parse_browser_event(role: Role, stream_id: str, event: dict[str, Any]) -> ProviderUpdate | None:
    return iris.parse_event("slr" if role == "client" else "asr", stream_id, event)


def forget_session(session_id: str) -> None:
    fixture.forget_session(session_id)
