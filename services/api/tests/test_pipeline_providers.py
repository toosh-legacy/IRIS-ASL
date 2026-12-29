import asyncio
import json
import os
import subprocess
import sys
from typing import Any

import httpx
import pytest

from app import providers
from app.config import ROOT, Settings
from app.providers import ProviderError, ProviderUpdate, fixture, iris

BASE = "https://api.sign-speak.com/v1"
KEY = "s8k_sk_test"
MINTED = {
    "id": "cs_1",
    "object": "realtime.client_secret",
    "client_secret": {"value": "s8k_cs_abc", "expires_at": 1796161130},
    "session": {},
    "ice_servers": [{"urls": ["stun:stun.example:3478"]}],
}


def live(**extra: Any) -> Settings:
    return Settings(
        app_mode="live",
        auth_mode="password",
        secret_key="x" * 32,
        sign_speak_api_key=KEY,
        **extra,
    )


class Api:
    def __init__(self, monkeypatch: pytest.MonkeyPatch, *answers: Any) -> None:
        self.requests: list[httpx.Request] = []
        self.waits: list[float] = []
        self._answers = list(answers)
        real = httpx.AsyncClient

        def client(**kwargs: Any) -> httpx.AsyncClient:
            return real(transport=httpx.MockTransport(self._answer), **kwargs)

        async def pause(seconds: float) -> None:
            self.waits.append(seconds)

        monkeypatch.setattr(iris.httpx, "AsyncClient", client)
        monkeypatch.setattr(iris, "sleep", pause)

    def _answer(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        answer = self._answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer


def failure(status: int, code: str, **headers: str) -> httpx.Response:
    body = {"error": {"type": "x", "code": code, "message": f"secret {KEY}"}, "request_id": "r"}
    return httpx.Response(status, json=body, headers=headers)


async def test_signing_secret_uses_the_documented_request(monkeypatch):
    api = Api(monkeypatch, httpx.Response(201, json=MINTED))
    _, credentials = await iris.start(live(), "slr", "s-mint")
    [request] = api.requests
    assert str(request.url) == f"{BASE}/realtime/client_secrets"
    assert request.headers["authorization"] == f"Bearer {KEY}"
    assert request.headers["sign-speak-beta"] == "slr-continuous, sign-activity-detection"
    assert json.loads(request.content) == {
        "expires_after_seconds": 120,
        "session": {
            "modalities": ["slr"],
            "slr": {
                "model": "iris.5.view",
                "continuous": True,
                "eagerness": "patient",
                "fps": 30,
                "sign_activity_detection": {"enabled": True, "autotrigger": True},
            },
        },
    }
    assert credentials.client_secret == "s8k_cs_abc"
    assert credentials.calls_url == f"{BASE}/realtime/calls"
    assert KEY not in credentials.model_dump_json()


async def test_speech_can_be_switched_off(monkeypatch):
    api = Api(monkeypatch, httpx.Response(201, json=MINTED))
    with pytest.raises(ProviderError) as error:
        await iris.start(live(stt_provider="off"), "asr", "s-asr")
    assert error.value.code == "provider_unavailable" and not api.requests
    await iris.start(live(stt_provider="sign-speak"), "asr", "s-asr")
    assert json.loads(api.requests[0].content)["session"] == {
        "modalities": ["asr"],
        "asr": {"model": "asr.1"},
    }
    assert "sign-speak-beta" not in api.requests[0].headers


async def test_live_without_a_key_never_falls_back_to_the_fixture(monkeypatch):
    settings = live()
    settings.sign_speak_api_key = ""
    monkeypatch.setattr(providers, "get_settings", lambda: settings)
    monkeypatch.setattr(fixture, "start", lambda *_: pytest.fail("fixture used in live mode"))
    with pytest.raises(ProviderError) as error:
        await providers.start_stream("client", "s", None, session_id="x")  # type: ignore[arg-type]
    assert error.value.code == "provider_unavailable"


@pytest.mark.parametrize(
    ("answers", "code", "tries"),
    [
        ([failure(401, "invalid_api_key")], "provider_auth", 1),
        ([failure(402, "insufficient_credits")], "provider_quota", 1),
        ([failure(429, "quota_exceeded")], "provider_quota", 1),
        ([failure(403, "beta_required")], "provider_config", 1),
        ([failure(418, "brand_new_code")], "provider_config", 1),
        ([failure(429, "rate_limited")] * 3, "provider_busy", 3),
        ([failure(429, "rate_limited", **{"retry-after": "60"})], "provider_busy", 1),
        ([failure(503, "overloaded"), httpx.Response(502)] * 2, "provider_busy", 3),
        ([httpx.ConnectError("down")] * 3, "provider_unavailable", 3),
        ([httpx.Response(201, json={"nope": KEY})], "provider_error", 1),
    ],
)
async def test_failures_map_to_safe_codes(monkeypatch, answers, code, tries):
    api = Api(monkeypatch, *answers)
    with pytest.raises(ProviderError) as error:
        await iris.start(live(), "slr", "s-fail")
    assert error.value.code == code
    assert KEY not in error.value.message
    assert len(api.requests) == tries


async def test_a_retry_can_succeed(monkeypatch):
    api = Api(
        monkeypatch,
        failure(503, "overloaded", **{"retry-after": "3"}),
        httpx.Response(201, json=MINTED),
    )
    await iris.start(live(), "slr", "s-retry")
    assert api.waits == [3.0]


async def test_stop_hangs_up_once_and_a_late_call_is_hung_up(monkeypatch):
    api = Api(monkeypatch, httpx.Response(201, json=MINTED), httpx.Response(200))
    handle, _ = await iris.start(live(), "slr", "s-stop")
    await handle.stop()
    assert len(api.requests) == 1
    handle.set_call(f"{BASE}/realtime/calls/call_abc-1")
    await handle.stop()
    await handle.stop()
    assert [(r.method, str(r.url)) for r in api.requests[1:]] == [
        ("DELETE", f"{BASE}/realtime/calls/call_abc-1")
    ]


@pytest.mark.parametrize(
    "url",
    [
        "https://evil.example/v1/realtime/calls/call_1",
        "https://api.sign-speak.com.evil.example/v1/realtime/calls/call_1",
        "https://api.sign-speak.com@evil.example/v1/realtime/calls/call_1",
        "http://api.sign-speak.com/v1/realtime/calls/call_1",
        f"{BASE}/realtime/calls/",
        f"{BASE}/realtime/calls/../../admin/api_keys",
        f"{BASE}/realtime/calls/call_1/x",
        f"{BASE}/realtime/calls/call_1?x=1",
        f"{BASE}/files/file_1",
    ],
)
def test_the_key_is_only_ever_sent_to_a_call_url(url):
    with pytest.raises(ValueError):
        iris.IrisStream(live(), "s").set_call(url)


# --- Relayed events ---


@pytest.fixture
async def stream(monkeypatch):
    Api(monkeypatch, httpx.Response(201, json=MINTED), httpx.Response(201, json=MINTED))
    await iris.start(live(stt_provider="sign-speak"), "slr", "s-ev")
    await iris.start(live(stt_provider="sign-speak"), "asr", "s-asr")
    return "s-ev"


def delta(*segments: tuple[str, float, float, str, str], kind: str = "delta", modality="slr"):
    return {
        "type": f"{modality}.transcript.{kind}",
        "event_id": "evt_1",
        "item_id": "item_1",
        "model": "iris.5.view",
        "text": "ignored",
        "added_later": True,
        "segments": [
            {"id": i, "start": a, "end": b, "text": t, **({"status": s} if s else {})}
            for i, a, b, t, s in segments
        ],
    }


def test_phrases_keep_their_key_when_the_provider_renames_the_segment(stream):
    first = providers.parse_browser_event(
        "client", stream, delta(("seg_a", 0, 1.5, "Yes, you", "tentative"))
    )
    second = providers.parse_browser_event(
        "client",
        stream,
        delta(("seg_b", 0, 1.8, "Yes, you can", "final"), ("seg_c", 1.8, 2, "go", "tentative")),
    )
    assert first.phrases[0].key == second.phrases[0].key == "item_1:0"
    assert [p.status for p in second.phrases] == ["final", "tentative"]
    assert second.phrases[0].end_ms - second.phrases[0].start_ms == 1800
    done = providers.parse_browser_event(
        "client", stream, delta(("seg_d", 0, 2, "Yes, you can go", ""), kind="done")
    )
    assert done.phrases[0].status == "final" and done.phrases[0].closes


@pytest.mark.parametrize(
    ("event", "expected"),
    [
        ({"type": "session.waiting", "queue_position": 2}, ("starting", "provider_waiting")),
        ({"type": "session.admitted", "session": {}}, ("active", None)),
        ({"type": "session.ended", "reason": "hung_up"}, ("idle", None)),
        ({"type": "session.ended", "reason": "worker_error"}, ("error", "provider_error")),
        (
            {"type": "error", "fatal": True, "error": {"code": "quota_exceeded", "message": KEY}},
            ("error", "provider_quota"),
        ),
    ],
)
def test_session_events(stream, event, expected):
    update = providers.parse_browser_event("client", stream, event)
    assert (update.state, update.code) == expected
    assert KEY not in (update.message or "")


def test_activity(stream):
    event = {"type": "sign_activity_detection.activity", "state": "signing"}
    assert providers.parse_browser_event("client", stream, event) == ProviderUpdate(
        activity="signing"
    )


@pytest.mark.parametrize(
    "event",
    [
        {},
        {"type": 7},
        {"type": "brand.new", "text": "x"},
        {"type": "usage.update", "usage": {"input_seconds": 3}},
        {"type": "error", "fatal": False, "error": {"code": "invalid_event"}},
        {"type": "sign_activity_detection.activity", "state": "sad"},
        {"type": "slr.transcript.delta", "item_id": "i"},
        delta(("s", 2, 1, "backwards", "final")),
        delta(("s", -1, 1, "negative", "final")),
        delta(("s", 0, float("nan"), "nan", "final")),
        delta(("s", 0, 1, "x" * 5000, "final")),
        delta(("s", 0, 1, "odd status", "certain")),
        delta(("s", 0, 1, "wrong stream", ""), modality="asr"),
    ],
)
def test_unknown_or_malformed_events_are_ignored(stream, event):
    assert providers.parse_browser_event("client", stream, event) is None


def test_events_for_unknown_streams_are_ignored():
    event = delta(("s", 0, 1, "hello", "final"))
    assert providers.parse_browser_event("client", "never-started", event) is None


def test_speech_events(stream):
    event = delta(("s", 0, 1, "What next?", ""), kind="done", modality="asr")
    update = providers.parse_browser_event("therapist", "s-asr", event)
    assert update.phrases[0].text == "What next?" and update.phrases[0].closes


# --- Fixture ---


class Heard:
    def __init__(self) -> None:
        self.updates: list[ProviderUpdate] = []

    async def __call__(self, update: ProviderUpdate) -> None:
        self.updates.append(update)

    def finals(self) -> list[str]:
        return [p.text for u in self.updates for p in u.phrases or [] if p.status == "final"]

    async def until(self, count: int) -> None:
        async with asyncio.timeout(20):
            while len(self.finals()) < count:
                await asyncio.sleep(0.005)


TURNS = fixture.script()["turns"]


def texts(role: str) -> list[str]:
    return [t["text"] for t in TURNS if t["speaker"] == role]


async def test_fixture_grows_and_locks_each_turn():
    heard = Heard()
    stream = fixture.start("f1", "client", heard, 200)
    await heard.until(1)
    await stream.stop()
    first = [(p.text, p.status) for u in heard.updates for p in u.phrases or []]
    assert [s for _, s in first] == ["tentative"] * len(texts("client")[0].split()) + [
        "finalizing",
        "final",
    ]
    assert heard.updates[0].state == "active"
    assert heard.updates[1].activity == "signing"


async def test_fixture_alone_skips_the_absent_therapist_then_resumes():
    heard = Heard()
    stream = fixture.start("f2", "client", heard, 200)
    await heard.until(2)
    await stream.stop()
    count = len(heard.updates)
    await asyncio.sleep(0.05)
    assert len(heard.updates) == count
    again = Heard()
    stream = fixture.start("f2", "client", again, 200)
    await again.until(len(texts("client")) - len(heard.finals()))
    await stream.stop()
    assert heard.finals() + again.finals() == texts("client")


async def test_fixture_interleaves_both_people_in_script_order():
    heard = Heard()
    streams = [fixture.start("f3", role, heard, 200) for role in ("therapist", "client")]
    await heard.until(len(TURNS))
    for stream in streams:
        await stream.stop()
    assert heard.finals() == [t["text"] for t in TURNS]


async def test_a_stream_stopped_before_it_ran_does_not_block_the_other():
    stream = fixture.start("f4", "client", Heard(), 200)
    await stream.stop()
    heard = Heard()
    other = fixture.start("f4", "therapist", heard, 200)
    await heard.until(len(texts("therapist")))
    await other.stop()
    assert heard.finals() == texts("therapist")


async def test_forgotten_sessions_start_over():
    for _ in range(2):
        heard = Heard()
        stream = fixture.start("f5", "client", heard, 200)
        await heard.until(1)
        await stream.stop()
        fixture.forget_session("f5")
        assert heard.finals()[0] == texts("client")[0]


def test_the_simulation_keeps_the_pace_of_a_conversation():
    words = sum(len(turn["text"].split()) for turn in TURNS)
    gaps = len(TURNS) * (fixture.SETTLE_S + fixture.GAP_S)
    assert 2 <= 1 / fixture.WORD_S <= 3  # words a second
    assert 120 <= words * fixture.WORD_S + gaps <= 300


def test_the_optional_model_sdk_is_not_loaded_unless_configured():
    """It is most of the start-up time, and a restart drops every unsaved caption."""
    code = "import sys, app.main; sys.exit('anthropic' in sys.modules)"
    env = {**os.environ, "APP_MODE": "fixture", "AUTH_MODE": "demo", "LLM_PROVIDER": "off"}
    cmd = [sys.executable, "-c", code]
    done = subprocess.run(cmd, env=env, cwd=ROOT / "services" / "api")  # noqa: S603
    assert done.returncode == 0


async def test_speech_after_a_silence_is_placed_when_it_was_said(monkeypatch):
    """In a real call the provider's audio clock stood still while nobody spoke."""
    Api(monkeypatch, httpx.Response(201, json=MINTED))
    await iris.start(live(stt_provider="sign-speak"), "asr", "s-gap")
    clock = iris._clocks["s-gap"]
    starts = []
    for item, now, start in (("q1", 5_000, 4.0), ("q2", 17_000, 5.0)):
        monkeypatch.setattr(clock, "now_ms", lambda now=now: now)
        event = {
            "type": "asr.transcript.done",
            "item_id": item,
            "segments": [{"id": item, "start": start, "end": start + 1, "text": "How was it?"}],
        }
        update = providers.parse_browser_event("therapist", "s-gap", event)
        starts.append(update.phrases[0].start_ms)
    assert starts == [4_000, 16_000]


@pytest.mark.parametrize(("score", "unsure"), [(0.81, True), (0.98, False), (None, False)])
def test_a_low_score_marks_the_caption(stream, score, unsure):
    event = delta(("s", 0, 1, "I felt hopeless.", "final"), kind="done") | {"confidence": score}
    update = providers.parse_browser_event("client", stream, event)
    assert [p.unsure for p in update.phrases] == [unsure]


async def test_a_second_answer_in_one_item_is_placed_when_it_was_signed(stream, monkeypatch):
    """In a real call two answers, twelve seconds apart, came as one item with no gap in it."""
    clock = iris._clocks["s-ev"]

    def at(now: int, *segments) -> list[int]:
        monkeypatch.setattr(clock, "now_ms", lambda: now)
        update = providers.parse_browser_event("client", stream, delta(*segments))
        return [p.start_ms for p in update.phrases]

    first = ("a", 0, 3, "I was angry.", "final")
    assert at(5_000, first) == [2_000]
    assert at(20_000, first, ("b", 3, 6, "I missed the decision.", None)) == [2_000, 17_000]
    assert at(24_000, first, ("c", 3, 7, "I missed the decision.", "final")) == [2_000, 17_000]
