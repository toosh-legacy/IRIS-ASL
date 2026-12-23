"""Failures found by driving a real server: hostile input, races and a missing database."""

import asyncio
import base64
import json
from collections import Counter
from datetime import timedelta

import pytest

from app import access, security
from app.db import pool
from app.models.contracts import SummaryItem
from app.routers import events
from tests.conftest import Socket


@pytest.fixture
def no_database(monkeypatch):
    """Every request starts by looking its user up, so that is where an outage shows."""

    def apply(hang: bool = False) -> None:
        async def broken(_: str) -> None:
            if hang:
                await asyncio.sleep(60)
            raise ConnectionRefusedError

        for module in (security, events):
            monkeypatch.setattr(module, "user_from_token", broken)

    return apply


@pytest.mark.parametrize("encoding", ["utf-16", "utf-32"])
async def test_nul_cannot_hide_in_another_encoding(http, demo, encoding) -> None:
    response = await http.post(
        f"/sessions/{demo.session_id}/annotations",
        content=json.dumps({"body": "a\0b"}).encode(encoding),
        headers={
            "Authorization": f"Bearer {demo.therapist.token}",
            "Content-Type": "application/json",
        },
    )
    assert response.status_code == 422


@pytest.mark.parametrize("moment", ["0001-01-01T00:00:00+23:59", "9999-12-31T23:59:59-23:59"])
async def test_cursor_outside_the_calendar_is_refused(demo, moment) -> None:
    cursor = base64.urlsafe_b64encode(f"{moment}|x".encode()).decode()
    response = await demo.therapist.get(f"/clients/{demo.client_id}/sessions?cursor={cursor}")
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_cursor"


async def test_a_saved_summary_can_always_be_read_back(demo) -> None:
    path = f"/sessions/{demo.session_id}/summary"
    longest = 0
    for length in (190, 195, 196, 200):
        revision = (await demo.therapist.get(path)).json()["revision"]
        item = SummaryItem(id="x" * length, text="A note.", origin="clinician").model_dump()
        body = {"items": [item], "status": "draft", "expected_revision": revision}
        if (await demo.therapist.patch(path, body)).status_code == 200:
            longest = length
        assert (await demo.therapist.get(path)).status_code == 200
    assert longest >= 190


@pytest.mark.parametrize("value", ["yes", "on", 1, "true"])
async def test_consent_is_only_ever_a_real_true(demo, value) -> None:
    path = f"/sessions/{demo.session_id}/consent"
    response = await demo.client.post(path, {"scopes": {"live_processing": value}})
    assert response.status_code == 422


async def test_editing_a_note_while_it_is_deleted(demo) -> None:
    seen: Counter[int] = Counter()
    for _ in range(40):
        path = f"/sessions/{demo.session_id}/annotations"
        note = (await demo.therapist.post(path, {"body": "x"})).json()["id"]
        edits = [demo.therapist.patch(f"/annotations/{note}", {"body": "y"}) for _ in range(3)]
        done = await asyncio.gather(*edits, demo.therapist.delete(f"/annotations/{note}"))
        seen.update(r.status_code for r in done)
    assert set(seen) <= {200, 204, 404}, seen


async def test_wrong_guesses_elsewhere_do_not_lock_the_owner_out(http) -> None:
    async def login(address: str) -> int:
        # The limiter reads the peer address, which the ASGI transport lets a test choose.
        import httpx

        from app.main import app

        transport = httpx.ASGITransport(app=app, client=(address, 1))
        async with httpx.AsyncClient(transport=transport, base_url="http://test/api") as peer:
            body = {"email": "owner@example.test", "password": "wrong-password"}
            return (await peer.post("/auth/login", json=body)).status_code

    assert [await login("203.0.113.9") for _ in range(11)][-1] == 429
    assert await login("198.51.100.1") == 401


@pytest.mark.parametrize("hang", [False, True])
async def test_stop_works_without_the_database(
    demo, provider, no_database, monkeypatch, hang
) -> None:
    monkeypatch.setattr(access, "LOOKUP_S", 0.1)
    await demo.client.consent(live_processing=True)
    await demo.client.post(f"/sessions/{demo.session_id}/recognition/start")
    no_database(hang)
    async with asyncio.timeout(1):
        response = await demo.therapist.post(f"/sessions/{demo.session_id}/recognition/stop")
    assert response.status_code == 200
    assert response.json()["processing_hold"]["role"] == "therapist"
    assert demo.live.streams == {}


async def test_stop_without_the_database_still_checks_who_asks(
    demo, launch, http, provider, no_database
) -> None:
    other = await launch()
    await demo.client.consent(live_processing=True)
    await demo.client.post(f"/sessions/{demo.session_id}/recognition/start")
    path = f"/sessions/{demo.session_id}/recognition/stop"
    no_database()
    expired = security.issue_token(demo.client.user["id"], ttl=-1)
    for token in (other.therapist.token, other.client.token, expired, "x.y"):
        response = await http.post(path, headers={"Authorization": f"Bearer {token}"})
        assert response.status_code in (401, 500)
    assert demo.live.streams and not demo.live.holds


async def test_ending_is_retried_until_it_is_recorded(demo, monkeypatch) -> None:
    from app.routers import sessions

    async def broken(*_: object) -> None:
        raise ConnectionResetError

    path = f"/sessions/{demo.session_id}/end"
    with monkeypatch.context() as patch:
        patch.setattr(sessions, "audit", broken)
        assert (await demo.therapist.post(path)).status_code == 500
    assert (await demo.therapist.post(path)).status_code == 200
    query = "SELECT state FROM sessions WHERE id = $1"
    assert await pool().fetchval(query, demo.session_id) == "ended"


@pytest.mark.parametrize("hang", [False, True])
async def test_a_database_outage_does_not_sign_sockets_out(
    demo, no_database, monkeypatch, hang
) -> None:
    monkeypatch.setattr(events, "AUTH_TIMEOUT_S", 0.2)
    no_database(hang)
    socket = Socket(f"/sessions/{demo.session_id}/events")
    await socket.send({"type": "auth", "token": demo.client.token})
    assert await socket.closed() == 1011  # the browser retries this, but not 4401


async def test_nul_in_a_socket_path_is_just_unknown(demo) -> None:
    socket = Socket("/sessions/\0/events")
    await socket.send({"type": "auth", "token": demo.client.token})
    assert await socket.closed() == 4404


async def test_a_second_drop_gets_its_own_grace_period(demo, provider, monkeypatch) -> None:
    monkeypatch.setattr("app.live.OWNER_GRACE_S", 0.6)
    await demo.client.consent(live_processing=True)
    first = await demo.client.connect()
    await demo.client.post(f"/sessions/{demo.session_id}/recognition/start")
    await first.close()
    await asyncio.sleep(0.4)
    second = await demo.client.connect()
    await second.close()
    await asyncio.sleep(0.4)  # past the first deadline, not the second
    assert "client" in demo.live.streams
    await asyncio.sleep(0.5)
    assert "client" not in demo.live.streams


async def test_lines_can_be_saved_in_a_session_left_open_for_weeks(demo, provider) -> None:
    await demo.client.consent(live_processing=True, transcript_persistence=True)
    demo.live.started_at -= timedelta(days=40)
    await demo.client.post(f"/sessions/{demo.session_id}/recognition/start")
    await provider.say("client", "I felt relieved today.")
    line = demo.live.ordered_transcripts()[-1].model_dump()
    response = await demo.client.act(line, "confirm")
    assert response.status_code == 200 and response.json()["persisted"]


@pytest.mark.parametrize("hang", [False, True])
async def test_withdrawing_without_the_database_stops_captions_and_is_saved_later(
    demo, provider, no_database, monkeypatch, hang
) -> None:
    await demo.client.consent(live_processing=True, memory_retrieval=True)
    path = f"/sessions/{demo.session_id}"
    await demo.client.post(f"{path}/recognition/start")
    with monkeypatch.context() as patch:
        patch.setattr(access, "LOOKUP_S", 0.1)
        users = [(m, m.user_from_token) for m in (security, events)]
        no_database(hang)
        body = {"scopes": {"live_processing": False}}
        async with asyncio.timeout(1):
            response = await demo.client.post(f"{path}/consent", body)
        # The choice took effect, but the reply must not claim it was saved.
        assert response.status_code == 503
        assert response.json()["error"]["code"] == "not_saved"
        assert demo.live.streams == {}
        granting = await demo.client.post(f"{path}/consent", {"scopes": {"live_processing": True}})
        assert granting.status_code == 503
        for module, original in users:
            monkeypatch.setattr(module, "user_from_token", original)
    assert (await demo.client.post(f"{path}/recognition/start")).status_code == 403
    # Any later change carries it along instead of bringing the old answer back.
    state = await demo.client.consent(memory_retrieval=False)
    assert state["scopes"]["live_processing"] is False
    query = (
        "SELECT granted FROM consents WHERE session_id = $1 AND participant_id = $2"
        " AND scope = 'live_processing' ORDER BY version DESC LIMIT 1"
    )
    assert await pool().fetchval(query, demo.session_id, demo.client.user["id"]) is False
