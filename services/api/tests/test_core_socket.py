import json

import pytest

from app.routers import events
from app.security import issue_token
from tests.conftest import Socket


def path(demo) -> str:
    return f"/sessions/{demo.session_id}/events"


async def test_auth_timeout(demo, monkeypatch) -> None:
    monkeypatch.setattr(events, "AUTH_TIMEOUT_S", 0.05)
    assert await Socket(path(demo)).closed() == 4401


@pytest.mark.parametrize(
    "frame", [{"type": "ping"}, "not json", {"type": "auth", "token": "bad"}, {"type": "auth"}]
)
async def test_first_frame_must_be_valid_auth(demo, frame) -> None:
    socket = Socket(path(demo))
    await socket.send(frame)
    assert await socket.closed() == 4401
    assert socket.events == []


async def test_expired_token_and_expiry_while_connected(demo) -> None:
    late = Socket(path(demo))
    await late.send({"type": "auth", "token": issue_token(demo.client.user["id"], ttl=-1)})
    assert await late.closed() == 4401
    short = Socket(path(demo))
    await short.send({"type": "auth", "token": issue_token(demo.client.user["id"], ttl=2)})
    await short.until("snapshot")
    assert await short.closed() == 4401


async def test_bad_origin(demo) -> None:
    socket = Socket(path(demo), origin="https://evil.test")
    await socket.send({"type": "auth", "token": demo.client.token})
    assert await socket.closed() == 4403


async def test_non_member(demo, launch) -> None:
    other = await launch()
    socket = Socket(path(demo))
    await socket.send({"type": "auth", "token": other.client.token})
    assert await socket.closed() == 4404


async def test_oversized_and_flooding_sockets_close(demo) -> None:
    big = await demo.client.connect()
    await big.send(json.dumps({"type": "ping", "x": "a" * 70_000}))
    assert await big.closed() == 1009
    flood = await demo.client.connect()
    for _ in range(60):
        await flood.send({"type": "ping"})
    assert await flood.closed() == 1008


async def test_invalid_frame_is_reported_without_echo(demo) -> None:
    socket = await demo.client.connect()
    for frame in ('{"type":"SECRET"', "[" * 50_000, {"type": "signal", "payload": {"kind": "x"}}):
        await socket.send(frame)
        error = await socket.until("error")
        assert error["code"] == "invalid_frame" and "SECRET" not in json.dumps(error)
    await socket.send({"type": "ping"})
    await socket.until("pong")


async def test_signals_reach_only_the_other_role(demo, launch) -> None:
    stranger = await (await launch()).therapist.connect()
    therapist, client = await demo.therapist.connect(), await demo.client.connect()
    offer = {"kind": "description", "description": {"type": "offer", "sdp": "v=0\r\n"}}
    await client.send({"type": "signal", "payload": offer})
    event = await therapist.until("signal")
    assert event["from"] == "client" and event["payload"] == offer
    candidate = {"kind": "candidate", "candidate": None}
    await therapist.send({"type": "signal", "payload": candidate})
    assert (await client.until("signal"))["payload"] == candidate
    assert all(e["type"] != "signal" for e in await stranger.drain())
    assert [e["type"] for e in client.events].count("signal") == 1


async def test_presence_and_envelope(demo) -> None:
    therapist = await demo.therapist.connect()
    assert therapist.events[0]["therapist"] == {"contexts": [], "retrieval": None}
    client = await demo.client.connect()
    assert client.events[0]["therapist"] is None

    def online(event) -> bool:
        return all(p["online"] for p in event["session"]["participants"])

    while not online(await therapist.until("session.state")):
        pass
    await client.close()
    while online(await therapist.until("session.state")):
        pass
    numbers = [e["sequence"] for e in therapist.events]
    assert numbers == sorted(set(numbers))
    assert {(e["schema_version"], e["session_id"]) for e in therapist.events} == {
        (1, demo.session_id)
    }


async def test_lost_owner_stops_their_stream(demo, provider, monkeypatch) -> None:
    monkeypatch.setattr("app.live.OWNER_GRACE_S", 0.05)
    therapist, client = await demo.therapist.connect(), await demo.client.connect()
    await demo.client.consent(live_processing=True)
    await demo.client.post(f"/sessions/{demo.session_id}/recognition/start")
    await client.close()
    while (status := (await therapist.until("provider.status"))["status"])["state"] != "paused":
        pass
    assert status["code"] == "disconnected" and len(provider.stopped) == 1
    assert demo.live.view().processing_hold is None


async def test_private_work_leaves_no_gap_in_what_the_client_sees(demo) -> None:
    socket = await demo.client.connect()
    for _ in range(3):
        await demo.therapist.post(f"/sessions/{demo.session_id}/annotations", {"body": "private"})
    await socket.send({"type": "ping"})
    await socket.until("pong")
    numbers = [e["sequence"] for e in socket.events]
    assert numbers == list(range(numbers[0], numbers[0] + len(numbers)))


async def test_a_second_tab_takes_the_call_over(demo) -> None:
    therapist, first = await demo.therapist.connect(), await demo.client.connect()
    await therapist.drain()
    second = await demo.client.connect()
    assert await first.closed() == 4409
    await therapist.send({"type": "signal", "payload": {"kind": "ready"}})
    assert (await second.until("signal"))["payload"] == {"kind": "ready"}
    # Handing over is not leaving: the other person stays online throughout.
    states = [e for e in await therapist.drain() if e["type"] == "session.state"]
    assert all(p["online"] for e in states for p in e["session"]["participants"])


async def test_an_abandoned_session_leaves_memory_and_opens_again(demo) -> None:
    from app.live import IDLE_TTL_S, registry

    socket = await demo.client.connect()
    live = demo.live
    live.last_used -= IDLE_TTL_S + 1
    await registry.sweep()
    assert registry.get(demo.session_id) is live  # someone is still in it
    await socket.close()
    live.last_used -= IDLE_TTL_S + 1
    await registry.sweep()
    assert registry.get(demo.session_id) is None
    state = (await demo.client.get(f"/sessions/{demo.session_id}")).json()
    assert state["state"] == "open"
