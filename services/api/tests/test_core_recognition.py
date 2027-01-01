import asyncio
from types import SimpleNamespace

import pytest

from app import live as live_module
from app import providers
from app.config import get_settings
from app.live import registry
from app.providers import ProviderError, ProviderUpdate, fixture
from app.providers.base import Phrase
from tests.conftest import settled

PROCESSING = {"transcript.updated", "context.updated", "retrieval.updated"}
PRIVATE = {"context.updated", "retrieval.updated"}
FELT = "I felt excluded during the team meeting."


def start(actor):
    return actor.post(f"/sessions/{actor.session_id}/recognition/start")


def stop(actor):
    return actor.post(f"/sessions/{actor.session_id}/recognition/stop")


def code(response) -> str:
    return response.json()["error"]["code"]


async def begin(demo, *roles: str) -> None:
    for role in roles or ("client",):
        actor = getattr(demo, role)
        await actor.consent(live_processing=True)
        response = await start(actor)
        assert response.status_code == 200, response.text


async def test_start_needs_own_consent(demo, provider) -> None:
    assert (r := await start(demo.client)).status_code == 403 and code(r) == "consent_required"
    await demo.therapist.consent(live_processing=True)
    assert (await start(demo.client)).status_code == 403
    await demo.client.consent(live_processing=True)
    assert (await start(demo.client)).json()["credentials"] is None
    assert (r := await start(demo.client)).status_code == 409 and code(r) == "already_active"
    assert len(provider.emits) == 1


async def test_hold_is_sticky(demo, provider) -> None:
    await begin(demo, "client", "therapist")
    state = (await stop(demo.client)).json()
    assert state["processing_hold"] == {"user_id": demo.client.user["id"], "role": "client"}
    assert {s["state"] for s in state["streams"].values()} == {"paused"}
    assert len(provider.stopped) == 2
    assert (await stop(demo.client)).json() == state
    assert (r := await start(demo.therapist)).status_code == 409 and code(r) == "held_by_other"
    assert (await start(demo.client)).status_code == 200
    assert (await start(demo.therapist)).status_code == 200


async def test_two_holds_need_both_people_and_never_deadlock(demo, provider) -> None:
    await begin(demo, "client", "therapist")
    await stop(demo.client)
    await stop(demo.therapist)
    assert (await start(demo.client)).status_code == 409
    assert demo.live.view().processing_hold.role == "therapist"
    assert (await start(demo.therapist)).status_code == 200
    assert (await start(demo.client)).status_code == 200


async def test_captions_flow_and_insights_stay_private(demo, provider) -> None:
    therapist, client = await demo.therapist.connect(), await demo.client.connect()
    await demo.client.consent(memory_retrieval=True)
    await begin(demo)
    await provider.say("client", "I felt", key="a", final=False)
    await provider.say("client", FELT, key="a")
    first = await client.until("transcript.updated")
    settled = await client.until("transcript.updated")
    assert first["transcript"]["state"] == "provisional"
    assert settled["transcript"]["state"] == "settled"
    assert first["transcript"]["utterance_id"] == settled["transcript"]["utterance_id"]
    assert settled["transcript"]["revision"] > first["transcript"]["revision"]

    ready = await therapist.until("context.updated", status="ready")
    assert ready["context"]["source_revision"] == settled["transcript"]["revision"]
    assert any(i["kind"] == "reported_feeling" for i in ready["context"]["items"])
    retrieval = (await therapist.until("retrieval.updated"))["retrieval"]
    assert retrieval["for_utterance_id"] == settled["transcript"]["utterance_id"]
    assert any("excluded" in r["quote"] for r in retrieval["results"])

    await client.drain()
    assert not PRIVATE & {e["type"] for e in client.events}
    again = await demo.client.connect()
    assert again.events[0]["therapist"] is None and again.events[0]["transcripts"]
    seen = (await demo.therapist.connect()).events[0]["therapist"]
    assert seen["contexts"] and seen["retrieval"]["results"]


async def test_therapist_lines_get_no_context(demo, provider) -> None:
    therapist = await demo.therapist.connect()
    await begin(demo, "client", "therapist")
    await provider.say("therapist", "I felt worried about the meeting.")
    assert "context.updated" not in {e["type"] for e in await therapist.drain()}


async def test_nothing_is_emitted_after_stop(demo, provider, monkeypatch) -> None:
    slow = asyncio.Event()

    async def slow_extract(*_, **__):
        await slow.wait()

    monkeypatch.setattr(live_module, "extract", slow_extract)
    therapist = await demo.therapist.connect()
    await begin(demo)
    await provider.say("client", FELT)
    await provider.say("client", "Half a thou", final=False)
    await therapist.until("context.updated", status="loading")
    stream = provider.latest["client"]
    response = await stop(demo.client)
    assert response.status_code == 200
    await therapist.until("session.state")
    slow.set()
    await provider.say("client", "Too late to appear.", stream=stream)
    late = {e["type"] for e in await therapist.drain()}
    assert not PROCESSING & late
    texts = [t.text for t in demo.live.transcripts.values()]
    assert texts == [FELT] and not demo.live.jobs and not demo.live.contexts


async def test_stop_overtakes_a_starting_provider(demo, provider) -> None:
    provider.gate = asyncio.Event()
    await demo.client.consent(live_processing=True)
    pending = asyncio.create_task(start(demo.client))
    while not provider.emits:
        await asyncio.sleep(0)
    assert (await stop(demo.therapist)).status_code == 200
    provider.gate.set()
    response = await pending
    assert response.status_code == 409 and code(response) == "stopped"
    assert provider.stopped == [provider.latest["client"]]
    assert demo.live.statuses["client"].state == "paused"


@pytest.mark.parametrize("revoker", ["client", "therapist"])
async def test_revoking_live_processing_stops_everything(demo, provider, revoker) -> None:
    await begin(demo, "client", "therapist")
    await getattr(demo, revoker).consent(live_processing=False)
    view = demo.live.view()
    assert view.processing_hold.role == revoker and len(provider.stopped) == 2
    assert {s.state for s in view.streams.values()} == {"paused"}
    other = demo.therapist if revoker == "client" else demo.client
    assert code(await start(other)) == "held_by_other"


async def test_provider_failure_is_visible_and_safe(demo, provider) -> None:
    client = await demo.client.connect()
    await demo.client.consent(live_processing=True)
    provider.error = ProviderError("provider_unavailable", "Captions are unavailable.")
    response = await start(demo.client)
    assert response.status_code == 503 and code(response) == "provider_unavailable"
    provider.error = RuntimeError("SECRET-MARKER")
    response = await start(demo.client)
    assert response.status_code == 503 and "SECRET" not in response.text
    provider.error = None
    assert (await start(demo.client)).status_code == 200
    emit = provider.emits[provider.latest["client"]]
    await emit(ProviderUpdate(state="error", code="rate_limited", message="Busy."))
    while (event := await client.until("provider.status"))["status"]["code"] != "rate_limited":
        pass
    assert event["status"]["state"] == "error" and demo.live.streams == {}


async def test_call_url_is_checked_and_accepted_late(demo, provider) -> None:
    await begin(demo)
    path = f"/sessions/{demo.session_id}/recognition/call"
    body = {"stream_id": provider.latest["client"], "call_url": "https://provider.test/calls/1"}
    evil = {**body, "call_url": "https://evil.test/"}
    assert (await demo.client.post(path, evil)).status_code == 422
    assert (await demo.client.post(path, body)).status_code == 204
    assert (await demo.therapist.post(path, body)).status_code == 409
    await stop(demo.client)
    assert (await demo.client.post(path, body)).status_code == 204
    assert len(provider.calls) == 2


async def test_end_is_final(demo, provider) -> None:
    await begin(demo)
    ended = await demo.therapist.post(f"/sessions/{demo.session_id}/end")
    assert ended.json()["state"] == "ended" and len(provider.stopped) == 1
    assert code(await start(demo.client)) == "session_ended"


async def test_relayed_provider_events_only_from_the_stream_owner(
    demo, provider, monkeypatch
) -> None:
    calls = []

    def parse(role, stream_id, event):
        calls.append((role, stream_id, event))
        return ProviderUpdate(activity="signing")

    monkeypatch.setattr(providers, "parse_browser_event", parse)
    client, therapist = await demo.client.connect(), await demo.therapist.connect()
    await begin(demo)
    first = provider.latest["client"]
    frame = {"type": "provider.event", "stream_id": first, "event": {"n": 1}}

    async def send(socket, data) -> None:
        await socket.send(data)
        await socket.send({"type": "ping"})
        await socket.until("pong")

    await send(client, frame)
    assert calls == []  # fixture sessions never accept relayed recognition
    demo.live.mode = "live"
    assert code(await start(demo.therapist)) == "mode_mismatch"
    monkeypatch.setattr(get_settings(), "app_mode", "live")
    await send(therapist, frame)
    await send(client, {**frame, "stream_id": "someone-else"})
    assert calls == []
    await send(client, frame)
    assert calls == [("client", first, {"n": 1})]
    await send(therapist, {"type": "provider.failed", "stream_id": first, "code": "x"})
    assert "client" in demo.live.streams
    await stop(demo.client)
    await start(demo.client)
    await send(client, frame)
    assert len(calls) == 1
    failed = {"type": "provider.failed", "stream_id": provider.latest["client"], "code": "ice"}
    await send(client, failed)
    assert demo.live.statuses["client"].state == "error" and demo.live.streams == {}
    await start(demo.client)
    left = {**failed, "stream_id": provider.latest["client"], "code": "disconnected"}
    await send(client, left)
    status = demo.live.statuses["client"]
    assert status.state == "paused" and "connection was lost" in status.message
    assert not demo.live.holds


async def test_newer_revision_cancels_the_older_job(demo, provider, monkeypatch) -> None:
    real, gate, started = live_module.extract, asyncio.Event(), []

    async def gated(text, *args, **kwargs):
        started.append(text)
        if len(started) == 1:
            await gate.wait()
        return await real(text, *args, **kwargs)

    monkeypatch.setattr(live_module, "extract", gated)
    therapist = await demo.therapist.connect()
    await begin(demo)
    await provider.say("client", "I felt excluded.")
    while not started:
        await asyncio.sleep(0.005)
    line = demo.live.ordered_transcripts()[0].model_dump()
    fixed = (await demo.client.act(line, "correct", "I felt included.")).json()
    gate.set()
    await therapist.until("retrieval.updated")
    await therapist.drain()
    ready = [e["context"] for e in therapist.events if e.get("status") == "ready"]
    assert {c["source_revision"] for c in ready} == {fixed["revision"]}


async def test_failed_extraction_is_reported_not_invented(demo, provider, monkeypatch) -> None:
    async def broken(*_, **__):
        raise RuntimeError("no")

    monkeypatch.setattr(live_module, "extract", broken)
    therapist = await demo.therapist.connect()
    await begin(demo)
    await provider.say("client", FELT)
    await therapist.until("context.updated", status="error")
    assert demo.live.contexts == {}


TURNS = fixture.script()["turns"]


async def played(demo) -> list[str]:
    async with asyncio.timeout(20):
        while demo.live.streams:
            await asyncio.sleep(0.02)
    await settled(demo.live)
    return [line.text for line in demo.live.ordered_transcripts()]


async def test_the_simulated_conversation_runs_end_to_end(demo, monkeypatch) -> None:
    # A slow machine must not let the first voice begin before the second has started.
    monkeypatch.setattr("app.providers.fixture.FIRST_DELAY_S", get_settings().fixture_speed)
    for actor in (demo.client, demo.therapist):
        await actor.consent(live_processing=True, transcript_persistence=True)
    for actor in (demo.client, demo.therapist):
        await start(actor)
    assert await played(demo) == [turn["text"] for turn in TURNS]
    assert all(t.state == "settled" and t.persisted for t in demo.live.transcripts.values())


@pytest.mark.simulation
async def test_a_coarse_clock_keeps_the_conversation_in_order(demo, monkeypatch) -> None:
    """Windows may only move its clock every 16 ms, which is seconds of a sped-up script."""
    loop, tick, open_stream = asyncio.get_running_loop(), 1 / 64, providers.start_stream
    fine = loop.time

    async def slow_open(*args, **kwargs):
        await asyncio.sleep(2 * tick)  # the second side opens a little after the first
        return await open_stream(*args, **kwargs)

    monkeypatch.setattr(loop, "time", lambda: fine() // tick * tick)
    monkeypatch.setattr(loop, "_clock_resolution", tick)
    monkeypatch.setattr(providers, "start_stream", slow_open)
    monkeypatch.setattr("app.providers.fixture.FIRST_DELAY_S", get_settings().fixture_speed)
    for actor in (demo.client, demo.therapist):
        await actor.consent(live_processing=True, transcript_persistence=True)
    await start(demo.client)
    assert await played(demo) == [turn["text"] for turn in TURNS]


async def test_lines_that_begin_together_stay_in_the_order_they_arrived(demo) -> None:
    live = await registry.open(demo.session_id)
    lines = {"utt_c": 20, "utt_z": 10, "utt_a": 10, "utt_m": 10}
    live.transcripts = {
        id: SimpleNamespace(utterance_id=id, t_start_ms=at) for id, at in lines.items()
    }
    found = [line.utterance_id for line in live.ordered_transcripts()]
    live.transcripts = {}
    assert found == ["utt_z", "utt_a", "utt_m", "utt_c"]


@pytest.mark.simulation
@pytest.mark.parametrize("alone", ["client", "therapist"])
async def test_one_person_alone_gets_the_whole_conversation(demo, alone) -> None:
    actor, absent = demo.client, demo.therapist
    if alone == "therapist":
        actor, absent = absent, actor
    await actor.connect()
    await actor.consent(live_processing=True, transcript_persistence=True)
    assert (await start(actor)).status_code == 200
    # Their partner opens the call while it plays, and finds it going on.
    await absent.connect()
    await absent.consent(live_processing=True)
    playing = demo.live.streams["therapist" if alone == "client" else "client"].id
    assert (await start(absent)).json()["stream_id"] == playing
    assert await played(demo) == [turn["text"] for turn in TURNS]
    assert all(t.persisted for t in demo.live.transcripts.values())
    reading = (await demo.therapist.get(f"/sessions/{demo.session_id}/reading")).json()
    assert {p["value"] for p in reading["so_far"]} >= {"Relieved", "Proud", "Frustrated", "Calm"}
    assert (await demo.client.get(f"/sessions/{demo.session_id}/reading")).status_code == 403


@pytest.mark.simulation
async def test_a_stand_in_leaves_with_the_person_who_brought_it(
    demo, provider, monkeypatch
) -> None:
    monkeypatch.setattr(live_module, "OWNER_GRACE_S", 0)
    socket = await demo.therapist.connect()
    await begin(demo, "therapist")
    assert set(demo.live.streams) == {"client", "therapist"}
    await socket.close()
    async with asyncio.timeout(5):
        while demo.live.streams:
            await asyncio.sleep(0.01)
    assert len(provider.stopped) == 2


@pytest.mark.simulation
async def test_leaving_ends_the_simulation_at_once(demo, provider) -> None:
    socket = await demo.therapist.connect()
    await begin(demo, "therapist")
    mine = demo.live.streams["therapist"].id
    await socket.send({"type": "provider.failed", "stream_id": mine, "code": "disconnected"})
    await socket.until("provider.status")
    async with asyncio.timeout(1):
        while demo.live.streams:
            await asyncio.sleep(0.01)


@pytest.mark.simulation
async def test_nobody_stands_in_for_a_real_person(demo, provider) -> None:
    await demo.client.get(f"/sessions/{demo.session_id}")
    demo.live.sandbox = False
    await begin(demo, "therapist")
    assert set(demo.live.streams) == {"therapist"}
    assert not any(demo.live.consents[demo.client.user["id"]].scopes.values())


def go_live(demo, monkeypatch, recorded: bool = True) -> None:
    monkeypatch.setattr(get_settings(), "app_mode", "live")
    monkeypatch.setattr(get_settings(), "recorded_patient", recorded)
    demo.live.mode = "live"


@pytest.mark.simulation
async def test_a_recorded_patient_is_fed_by_the_therapist(demo, provider, monkeypatch) -> None:
    therapist = await demo.therapist.connect()
    go_live(demo, monkeypatch)
    await demo.therapist.consent(live_processing=True, transcript_persistence=True)
    started = (await start(demo.therapist)).json()
    recorded, streams = started["recorded"]["stream_id"], demo.live.streams
    assert (streams["therapist"].id, streams["client"].id) == (started["stream_id"], recorded)

    heard = []
    monkeypatch.setattr(
        providers, "parse_browser_event", lambda role, stream, event: heard.append((role, stream))
    )
    await therapist.send({"type": "provider.event", "stream_id": recorded, "event": {"type": "x"}})
    async with asyncio.timeout(5):
        while not heard:
            await asyncio.sleep(0.01)
    assert heard == [("client", recorded)]
    call = {"stream_id": recorded, "call_url": "https://provider.test/1"}
    path = f"/sessions/{demo.session_id}/recognition/call"
    assert (await demo.therapist.post(path, call)).status_code == 204

    # Its caption can begin in the rest before the question. It is still shown after it.
    await provider.say("therapist", "How was your week?")
    early = Phrase(key="a:0", text=FELT, start_ms=0, end_ms=9000, status="final", closes=True)
    await provider.emits[recorded](providers.ProviderUpdate(phrases=[early]))
    question, answer = demo.live.ordered_transcripts()
    assert (question.speaker, answer.speaker) == ("therapist", "client")
    assert answer.t_start_ms == question.t_end_ms

    # The patient comes in person: their own signing takes over, and the therapist is not cut off.
    await demo.client.connect()
    own = (await start(demo.client)).json()
    assert own["recorded"] is None
    assert demo.live.streams["client"].id == own["stream_id"] != recorded
    assert demo.live.streams["therapist"].id == started["stream_id"]
    assert provider.stopped == [recorded]


@pytest.mark.simulation
async def test_no_recording_unless_asked_for(demo, provider, monkeypatch) -> None:
    await demo.therapist.connect()
    go_live(demo, monkeypatch, recorded=False)
    await demo.therapist.consent(live_processing=True)
    assert demo.live.view().recorded_patient is False
    assert (await start(demo.therapist)).json()["recorded"] is None
    assert set(demo.live.streams) == {"therapist"}


@pytest.mark.simulation
async def test_no_recording_beside_a_real_person(demo, provider, monkeypatch) -> None:
    await demo.client.connect()
    await demo.therapist.connect()
    go_live(demo, monkeypatch)
    for actor in (demo.therapist, demo.client):
        await actor.consent(live_processing=True)
    assert (await start(demo.therapist)).json()["recorded"] is None
    assert set(demo.live.streams) == {"therapist"}
    demo.live._close_stream(demo.live.streams["therapist"], "idle")
    # Nobody plays the therapist in a live call.
    assert (await start(demo.client)).json()["recorded"] is None
    assert set(demo.live.streams) == {"client"}


@pytest.mark.simulation
async def test_a_stand_in_respects_a_no(demo, provider) -> None:
    await demo.client.consent(live_processing=True)
    await demo.client.consent(live_processing=False)
    demo.live.holds.clear()
    await begin(demo, "therapist")
    assert set(demo.live.streams) == {"therapist"}


async def test_a_line_cut_off_by_stop_gets_its_insight_after_resuming(
    demo, provider, monkeypatch
) -> None:
    monkeypatch.setattr(live_module, "DEBOUNCE_S", 1000)  # the stop always comes first
    therapist = await demo.therapist.connect()
    await begin(demo)
    await provider.say("client", FELT, key="a")
    await stop(demo.client)
    await therapist.drain()
    assert not demo.live.contexts and not demo.live.jobs
    monkeypatch.setattr(live_module, "DEBOUNCE_S", 0)
    assert (await start(demo.client)).status_code == 200
    ready = await therapist.until("context.updated", status="ready")
    assert any(i["kind"] == "reported_feeling" for i in ready["context"]["items"])


async def test_captions_started_with_nobody_connected_stop_themselves(
    demo, provider, monkeypatch
) -> None:
    monkeypatch.setattr(live_module, "OWNER_GRACE_S", 0.1)
    await begin(demo)
    await asyncio.sleep(0.3)
    assert demo.live.view().streams["client"].state == "paused"
    assert len(provider.stopped) == 1

    # A page that connects in time keeps its captions. A slow machine needs longer to connect.
    monkeypatch.setattr(live_module, "OWNER_GRACE_S", 1.0)
    assert (await start(demo.client)).status_code == 200
    await demo.client.connect()
    await asyncio.sleep(1.3)
    assert demo.live.view().streams["client"].state == "active"


async def test_a_server_that_captions_signing_only_leaves_the_therapist_out(
    demo, provider, monkeypatch
) -> None:
    await demo.client.consent(live_processing=True)
    await demo.therapist.consent(live_processing=True)
    demo.live.mode = "live"
    monkeypatch.setattr(get_settings(), "app_mode", "live")
    monkeypatch.setattr(get_settings(), "stt_provider", "off")
    assert code(await start(demo.therapist)) == "speech_off"
    assert demo.live.statuses["therapist"].state == "idle"
    assert (await start(demo.client)).status_code == 200
