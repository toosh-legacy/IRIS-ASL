"""Sign-Speak /v1 real time. Shapes and sources: docs/PROVIDER_CONTRACT.md.

The browser holds the media connection. This module mints its client secret, validates the
data-channel events the browser relays, and hangs the call up.
"""

import asyncio
import logging
import random
import time
from asyncio import sleep
from collections import OrderedDict
from typing import Annotated, Any, Literal
from urllib.parse import urlsplit

import httpx
from pydantic import BaseModel, Field, StringConstraints, ValidationError, model_validator

from app.config import Settings
from app.models.contracts import LiveCredentials
from app.providers.base import Phrase, ProviderError, ProviderUpdate

log = logging.getLogger(__name__)

Modality = Literal["slr", "asr"]
BETA = "slr-continuous, sign-activity-detection"
SECRET_TTL_S = 120
MAX_ATTEMPTS = 3
MAX_RETRY_WAIT_S = 5.0
MAX_STREAMS = 500

_AUTH = ("provider_auth", "The recognition service rejected this server's credentials.")
_CONFIG = ("provider_config", "The recognition service refused the session settings.")
_QUOTA = ("provider_quota", "The recognition account has no usage left.")
_BUSY = ("provider_busy", "The recognition service is busy. Try again shortly.")
_ENDED = ("provider_session_ended", "The recognition session ended. Start it again.")
_FAILED = ("provider_error", "The recognition service had a problem. Try again.")
_UNAVAILABLE = ("provider_unavailable", "Live recognition is not available.")

ERRORS: dict[str, tuple[str, str]] = {
    "missing_api_key": _AUTH,
    "invalid_api_key": _AUTH,
    "wrong_key_type": _AUTH,
    "insufficient_credits": _QUOTA,
    "account_suspended": _QUOTA,
    "quota_exceeded": _QUOTA,
    "invalid_parameter": _CONFIG,
    "invalid_model": _CONFIG,
    "unsupported_language": _CONFIG,
    "unknown_beta": _CONFIG,
    "beta_required": _CONFIG,
    "realtime_disabled": _CONFIG,
    "model_not_available": _CONFIG,
    "not_available": _CONFIG,
    "rate_limited": _BUSY,
    "too_many_waiting": _BUSY,
    "waiting_timeout": _BUSY,
    "overloaded": _BUSY,
    "session_expired": _ENDED,
    "internal_error": _FAILED,
}
RETRYABLE = {"rate_limited", "internal_error", "overloaded"}
END_REASONS = {
    "expired": _ENDED,
    "waiting_timeout": _BUSY,
    "quota_exceeded": _QUOTA,
    "worker_error": _FAILED,
}


def session_config(modality: Modality, model: str) -> dict[str, Any]:
    if modality == "asr":
        return {"modalities": ["asr"], "asr": {"model": "asr.1"}}
    return {
        "modalities": ["slr"],
        "slr": {
            "model": model,
            "continuous": True,
            # Of the settings tried on the same clips, these kept every feeling right and lost the
            # fewest words. docs/PROVIDER_CONTRACT.md has the comparison.
            "eagerness": "patient",
            "fps": 30,
            "sign_activity_detection": {"enabled": True, "autotrigger": True},
        },
    }


# The provider's score compares results, it is not a probability. In about 30 real captions, good
# ones were mostly 0.95 or more. The three below 0.9 were a "hopeful" read as "hopeless", an
# invented detail, and a sentence with half its meaning gone.
UNSURE_BELOW = 0.9


class _Secret(BaseModel):
    value: str = Field(pattern=r"^s8k_cs_")
    expires_at: int


class _Minted(BaseModel):
    client_secret: _Secret
    ice_servers: list[dict[str, Any]]


class IrisStream:
    def __init__(self, settings: Settings, stream_id: str) -> None:
        self._base = settings.sign_speak_base_url.rstrip("/")
        self._key = settings.sign_speak_api_key
        self._stream_id = stream_id
        self._call_url: str | None = None
        self._stopped = False
        self._hangup: asyncio.Task[None] | None = None

    def set_call(self, call_url: str) -> None:
        prefix = f"{self._base}/realtime/calls/"
        call_id = call_url.removeprefix(prefix)
        # The server sends its secret key to this URL, so nothing but an exact call path passes.
        if (
            urlsplit(self._base).scheme != "https"
            or not call_url.startswith(prefix)
            or not call_id.replace("_", "").replace("-", "").isalnum()
            or not call_id.isascii()
        ):
            raise ValueError("call_url is not a Sign-Speak call")
        if self._call_url is None:
            self._call_url = call_url
            if self._stopped:
                self._hangup = asyncio.create_task(self._hang_up())

    async def stop(self) -> None:
        self._stopped = True
        _clocks.pop(self._stream_id, None)
        if self._call_url and self._hangup is None:
            self._hangup = asyncio.create_task(self._hang_up())
        if self._hangup:
            await asyncio.shield(self._hangup)

    async def _hang_up(self) -> None:
        assert self._call_url is not None  # noqa: S101
        for attempt in range(MAX_ATTEMPTS):
            try:
                async with httpx.AsyncClient(timeout=5) as http:
                    res = await http.delete(
                        self._call_url, headers={"Authorization": f"Bearer {self._key}"}
                    )
                if res.status_code < 500 and res.status_code != 429:
                    if res.status_code not in (200, 404):
                        log.warning("provider hang-up refused: status=%s", res.status_code)
                    return
            except httpx.HTTPError as exc:
                log.warning("provider hang-up failed: %s", type(exc).__name__)
            await sleep(0.3 * 2**attempt)


def _error_from(res: httpx.Response) -> tuple[str, ProviderError]:
    try:
        code = str(res.json()["error"]["code"])
    except (ValueError, KeyError, TypeError):
        code = ""
    log.warning(
        "provider mint failed: status=%s code=%s request_id=%s",
        res.status_code,
        code if code in ERRORS else "unrecognized",
        res.headers.get("request-id", "")[:64],
    )
    if code in ERRORS:
        return code, ProviderError(*ERRORS[code])
    by_status = {401: _AUTH, 402: _QUOTA, 429: _BUSY, 503: _BUSY}
    fallback = _CONFIG if 400 <= res.status_code < 500 else _FAILED
    return code, ProviderError(*by_status.get(res.status_code, fallback))


async def _mint(settings: Settings, modality: Modality) -> _Minted:
    headers = {"Authorization": f"Bearer {settings.sign_speak_api_key}"}
    if modality == "slr":
        headers["Sign-Speak-Beta"] = BETA
    body = {
        "expires_after_seconds": SECRET_TTL_S,
        "session": session_config(modality, settings.sign_speak_model),
    }
    url = f"{settings.sign_speak_base_url.rstrip('/')}/realtime/client_secrets"
    error = ProviderError(*_UNAVAILABLE)
    async with httpx.AsyncClient(timeout=8) as http:
        for attempt in range(MAX_ATTEMPTS):
            wait = 0.5 * 2**attempt * random.uniform(0.8, 1.2)  # noqa: S311
            try:
                # Safe to repeat: an unused secret opens nothing and simply expires.
                res = await http.post(url, headers=headers, json=body)
            except httpx.HTTPError as exc:
                log.warning("provider mint failed: %s", type(exc).__name__)
                error = ProviderError(*_UNAVAILABLE)
            else:
                if res.status_code == 201:
                    try:
                        return _Minted.model_validate_json(res.content)
                    except ValidationError:
                        log.error("provider mint returned an unexpected shape")
                        raise ProviderError(*_FAILED) from None
                code, error = _error_from(res)
                if code not in RETRYABLE and not (code == "" and res.status_code >= 500):
                    raise error
                try:
                    wait = max(wait, float(res.headers.get("retry-after", 0)))
                except ValueError:
                    pass
            if attempt == MAX_ATTEMPTS - 1 or wait > MAX_RETRY_WAIT_S:
                break
            await sleep(wait)
    raise error


async def start(
    settings: Settings, modality: Modality, stream_id: str
) -> tuple[IrisStream, LiveCredentials]:
    if not settings.sign_speak_api_key:
        raise ProviderError(*_UNAVAILABLE)
    if modality == "asr" and settings.stt_provider != "sign-speak":
        raise ProviderError("provider_unavailable", "Spoken captions are not set up.")
    minted = await _mint(settings, modality)
    _clocks[stream_id] = _Clock()
    while len(_clocks) > MAX_STREAMS:
        _clocks.popitem(last=False)
    return IrisStream(settings, stream_id), LiveCredentials(
        client_secret=minted.client_secret.value,
        expires_at=minted.client_secret.expires_at,
        ice_servers=minted.ice_servers,
        calls_url=f"{settings.sign_speak_base_url.rstrip('/')}/realtime/calls",
        modality=modality,
    )


# --- Data-channel events relayed by the browser ---

Text = Annotated[str, StringConstraints(max_length=4000)]
ItemId = Annotated[str, StringConstraints(min_length=1, max_length=200)]
Seconds = Annotated[float, Field(ge=0, le=86_400, allow_inf_nan=False)]


class _Segment(BaseModel):
    id: ItemId
    start: Seconds
    end: Seconds
    text: Text
    status: Literal["tentative", "finalizing", "final"] | None = None

    @model_validator(mode="after")
    def _ordered(self) -> "_Segment":
        if self.end < self.start:
            raise ValueError("segment ends before it starts")
        return self


class _TranscriptEvent(BaseModel):
    item_id: ItemId
    segments: list[_Segment] = Field(max_length=200)
    confidence: float | None = Field(default=None, allow_inf_nan=False)  # only on `done`


class _Activity(BaseModel):
    state: Literal["signing", "idle"]


class _Ended(BaseModel):
    reason: Annotated[str, StringConstraints(max_length=64)]


class _ProviderFault(BaseModel):
    code: Annotated[str, StringConstraints(max_length=100)]


class _ErrorEvent(BaseModel):
    error: _ProviderFault
    # "a `fatal` flag": anything but an explicit true leaves the session running.
    fatal: bool = False


class _Clock:
    """Places provider times on the stream's clock.

    A piece of an item is anchored to when its first text arrived, because one item can go on after
    a silence that its own times leave out. Pieces never move behind the ones before them. SLR
    segment times count from the start of their utterance, which is on no shared clock. ASR times
    are documented to count from the start of the call's audio, but in a real call that clock did
    not move through silence, which put a therapist's later questions before the answers.
    """

    def __init__(self) -> None:
        self.started = time.monotonic()
        self.items: dict[str, list[int]] = {}

    def now_ms(self) -> int:
        return int((time.monotonic() - self.started) * 1000)

    def offset(self, item_id: str, segments: list[_Segment]) -> list[int]:
        """What to add to the times of each piece."""
        anchors = self.items.setdefault(item_id, [])
        # Pieces that arrive together were said together.
        late = max(0, self.now_ms() - int(segments[-1].end * 1000))
        while len(anchors) < len(segments):
            anchors.append(max(late, anchors[-1] if anchors else 0))
        return anchors


_clocks: OrderedDict[str, _Clock] = OrderedDict()


def _phrases(clock: _Clock, event: _TranscriptEvent, done: bool) -> list[Phrase]:
    segments = [s for s in event.segments if s.text.strip()]
    if not segments:
        return []
    offsets = clock.offset(event.item_id, segments)
    score = event.confidence if done else None
    unsure = score is not None and score < UNSURE_BELOW
    # A segment id changes whenever its text or times do, so position in the item is the identity.
    return [
        Phrase(
            key=f"{event.item_id}:{i}",
            text=" ".join(s.text.split()),
            start_ms=offsets[i] + int(s.start * 1000),
            end_ms=offsets[i] + int(s.end * 1000),
            status="final" if done else (s.status or "tentative"),
            closes=done and i == len(segments) - 1,
            unsure=unsure,
        )
        for i, s in enumerate(segments)
    ]


def parse_event(modality: Modality, stream_id: str, event: dict[str, Any]) -> ProviderUpdate | None:
    """Unknown or malformed events, and events for a stopped stream, are ignored."""
    clock = _clocks.get(stream_id)
    if clock is None:
        return None
    try:
        return _parse(modality, clock, event)
    except ValidationError:
        log.warning("dropped a malformed provider event")
        return None


def _parse(modality: Modality, clock: _Clock, event: dict[str, Any]) -> ProviderUpdate | None:
    kind = event.get("type")
    if kind in (f"{modality}.transcript.delta", f"{modality}.transcript.done"):
        phrases = _phrases(
            clock, _TranscriptEvent.model_validate(event), str(kind).endswith("done")
        )
        return ProviderUpdate(phrases=phrases) if phrases else None
    if kind == "sign_activity_detection.activity" and modality == "slr":
        return ProviderUpdate(activity=_Activity.model_validate(event).state)
    if kind == "session.waiting":
        return ProviderUpdate(
            state="starting", code="provider_waiting", message="Waiting for a recognition slot."
        )
    if kind == "session.admitted":
        return ProviderUpdate(state="active")
    if kind == "session.ended":
        reason = _Ended.model_validate(event).reason
        if reason == "hung_up":
            return ProviderUpdate(state="idle")
        code, message = END_REASONS.get(reason, _ENDED)
        return ProviderUpdate(state="error", code=code, message=message)
    if kind == "error":
        fault = _ErrorEvent.model_validate(event)
        if fault.fatal:
            code, message = ERRORS.get(fault.error.code, _FAILED)
            return ProviderUpdate(state="error", code=code, message=message)
    return None
