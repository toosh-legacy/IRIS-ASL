import asyncio
from datetime import UTC, datetime, timedelta

import pytest

from app.db import pool
from app.routers import portal


async def meetings(actor, **match):
    found = (await actor.get("/meetings")).json()["meetings"]
    return [m for m in found if all(m[k] == v for k, v in match.items())]


def soon(**delta):
    return (datetime.now(UTC) + timedelta(**delta)).isoformat()


async def test_each_side_sees_its_own_calendar(demo):
    mine = await meetings(demo.client)
    theirs = await meetings(demo.therapist)
    assert {m["client"]["display_name"] for m in mine} == {"Jordan Vale"}
    assert {m["client"]["display_name"] for m in theirs} == {"Jordan Vale", "Sam Okoro"}
    assert [m["status"] for m in mine] == ["ended"] * 3 + ["open", "upcoming"]
    [now] = [m for m in mine if m["joinable"]]
    assert now["session_id"] == demo.session_id
    joined = await demo.client.post(f"/meetings/{now['id']}/join")
    assert joined.json() == {"session_id": demo.session_id}


async def test_the_patient_never_learns_of_personal_records(demo):
    path = f"/clients/{demo.client_id}/records"
    theirs = (await demo.therapist.get(path)).json()["records"]
    mine = (await demo.client.get(path)).json()["records"]
    assert len(theirs) == 5 and len(mine) == 3
    assert all(r["published_at"] and r["topics"] == [] and not r["mine"] for r in mine)
    attached = [r["id"] for m in await meetings(demo.client) for r in m["records"]]
    assert set(attached) == {r["id"] for r in mine}

    body = {"kind": "plan", "title": "Draft", "body": "Not ready", "session_id": demo.session_id}
    made = (await demo.therapist.post(path, body)).json()
    assert made["published_at"] is None and made["meeting_title"] == "Session 4"
    seen = lambda records: made["id"] in {r["id"] for r in records}  # noqa: E731
    assert not seen((await demo.client.get(path)).json()["records"])
    for method, sent in (("PATCH", {"publish": True}), ("DELETE", None)):
        refused = await demo.client.call(method, f"/records/{made['id']}", sent)
        assert refused.status_code == 404

    await demo.therapist.patch(f"/records/{made['id']}", {"publish": True})
    assert seen((await demo.client.get(path)).json()["records"])
    for method, sent in (("PATCH", {"title": "Mine"}), ("DELETE", None)):
        refused = await demo.client.call(method, f"/records/{made['id']}", sent)
        assert refused.status_code == 403
    await demo.therapist.patch(f"/records/{made['id']}", {"publish": False})
    assert not seen((await demo.client.get(path)).json()["records"])
    assert (await demo.therapist.delete(f"/records/{made['id']}")).status_code == 204


async def test_two_people_joining_together_share_one_room(demo):
    body = {"client_id": demo.client_id, "title": "Check", "starts_at": soon(minutes=5)}
    meeting = (await demo.therapist.post("/meetings", body)).json()
    assert meeting["joinable"] and meeting["session_id"] is None
    rooms = await asyncio.gather(
        *(a.post(f"/meetings/{meeting['id']}/join") for a in (demo.therapist, demo.client))
    )
    ids = {r.json()["session_id"] for r in rooms}
    assert len(ids) == 1
    [room] = ids
    assert (await demo.client.post(f"/sessions/{room}/join")).status_code == 200
    late = await demo.therapist.post(f"/meetings/{meeting['id']}/cancel")
    assert late.json()["error"]["code"] == "already_started"
    await demo.therapist.post(f"/sessions/{room}/end")
    again = await demo.client.post(f"/meetings/{meeting['id']}/join")
    assert again.json()["error"]["code"] == "session_ended"


async def test_the_door_is_shut_early_after_cancelling_and_to_patients_who_schedule(demo):
    body = {"client_id": demo.client_id, "title": "Later", "starts_at": soon(days=1)}
    assert (await demo.client.post("/meetings", body)).status_code == 403
    past = await demo.therapist.post("/meetings", {**body, "starts_at": soon(days=-1)})
    assert past.json()["error"]["code"] == "invalid_time"
    naive = await demo.therapist.post("/meetings", {**body, "starts_at": "2099-01-01T10:00:00"})
    assert naive.status_code == 422
    meeting = (await demo.therapist.post("/meetings", body)).json()
    early = await demo.client.post(f"/meetings/{meeting['id']}/join")
    assert early.json()["error"]["code"] == "too_early"
    assert (await demo.client.post(f"/meetings/{meeting['id']}/cancel")).status_code == 403
    assert (await demo.therapist.post(f"/meetings/{meeting['id']}/cancel")).json()[
        "status"
    ] == "cancelled"
    shut = await demo.client.post(f"/meetings/{meeting['id']}/join")
    assert shut.json()["error"]["code"] == "meeting_cancelled"


async def test_only_the_patient_checks_in_and_can_take_it_back(demo):
    [now] = await meetings(demo.client, status="open")
    path = f"/meetings/{now['id']}/checkin"
    assert (await demo.therapist.post(path, {"rating": 1})).status_code == 403
    for bad in (0, 6, 2.5, True, "3"):
        assert (await demo.client.post(path, {"rating": bad})).status_code == 422
    assert (await demo.client.post(path, {"rating": 4})).json()["checkin"] == 4
    assert (await meetings(demo.therapist, id=now["id"]))[0]["checkin"] == 4
    assert (await demo.client.post(path, {"rating": None})).json()["checkin"] is None
    [ended, *_] = await meetings(demo.client, status="ended")
    over = await demo.client.post(f"/meetings/{ended['id']}/checkin", {"rating": 3})
    assert over.status_code == 409


async def test_another_demo_is_out_of_reach(demo, launch):
    other = await launch()
    [now] = await meetings(other.client, status="open")
    record = (await other.therapist.get(f"/clients/{other.client_id}/records")).json()["records"][0]
    for actor in (demo.therapist, demo.client):
        for method, path, body in (
            ("POST", f"/meetings/{now['id']}/join", {}),
            ("POST", f"/meetings/{now['id']}/cancel", {}),
            ("POST", f"/meetings/{now['id']}/checkin", {"rating": 1}),
            ("GET", f"/meetings?client_id={other.client_id}", None),
            ("GET", f"/clients/{other.client_id}/records", None),
            ("PATCH", f"/records/{record['id']}", {"publish": False}),
            ("DELETE", f"/records/{record['id']}", None),
            ("POST", f"/clients/{other.client_id}/ask", {"question": "work"}),
        ):
            assert (await actor.call(method, path, body)).status_code == 404, path
    # A record cannot be pinned to someone else's meeting either.
    body = {"kind": "plan", "title": "x", "body": "x", "meeting_id": now["id"]}
    pinned = await demo.therapist.post(f"/clients/{demo.client_id}/records", body)
    assert pinned.status_code == 404


async def ask(demo, question):
    response = await demo.therapist.post(f"/clients/{demo.client_id}/ask", {"question": question})
    assert response.status_code == 200, response.text
    return response.json()


async def test_the_assistant_finds_and_cites(demo):
    said = await ask(demo, "What did Jordan say about the clinic?")
    assert [x["quote"] for x in said["lines"]] == [
        "I felt worried at the clinic because the nurse spoke too fast."
    ]
    said = await ask(demo, "What did Jordan say about family?")
    assert len(said["lines"]) == 3
    felt = await ask(demo, "How did Jordan feel about family?")
    assert "Lonely (2), Happy (1)" in felt["text"] and len(felt["lines"]) == 3
    assert len((await ask(demo, "When was Jordan worried?"))["lines"]) == 2
    [given] = (await ask(demo, "Which prescriptions are there?"))["records"]
    assert given["kind"] == "prescription"
    personal = await ask(demo, "Show my personal notes")
    assert len(personal["records"]) == 2 and not any(r["published_at"] for r in personal["records"])
    assert (await ask(demo, "When was our last meeting?"))["meetings"][0]["title"] == "Session 3"
    nothing = await ask(demo, "Did Jordan mention a submarine?")
    assert "found nothing" in nothing["text"] and not nothing["lines"] + nothing["records"]


async def test_the_assistant_does_not_judge_and_respects_memory_consent(demo):
    assert (await ask(demo, "Is Jordan depressed about work?"))["text"].startswith("I can't assess")
    refused = await demo.client.post(f"/clients/{demo.client_id}/ask", {"question": "work"})
    assert refused.status_code == 403
    ended = await meetings(demo.client, status="ended")
    for meeting in ended:
        await demo.client.post(
            f"/sessions/{meeting['session_id']}/consent", {"scopes": {"memory_retrieval": False}}
        )
    assert (await ask(demo, "How did Jordan feel about family?"))["lines"] == []


async def test_a_session_started_directly_is_on_the_calendar(demo):
    made = (await demo.therapist.post("/sessions", {"client_id": demo.client_id})).json()
    [entry] = await meetings(demo.client, session_id=made["id"])
    assert entry["status"] == "open" and entry["joinable"]


async def test_a_record_is_only_shared_by_a_real_true(demo):
    path = f"/clients/{demo.client_id}/records"
    body = {"kind": "plan", "title": "Draft", "body": "Not ready"}
    made = (await demo.therapist.post(path, body)).json()
    for value in ("yes", "true", 1):
        sent = await demo.therapist.post(path, {**body, "publish": value})
        edited = await demo.therapist.patch(f"/records/{made['id']}", {"publish": value})
        assert sent.status_code == edited.status_code == 422


async def test_a_record_deleted_meanwhile_is_not_logged_as_published(demo, monkeypatch):
    path = f"/clients/{demo.client_id}/records"
    body = {"kind": "plan", "title": "Draft", "body": "Not ready"}
    made = (await demo.therapist.post(path, body)).json()["id"]
    allowed = portal._own_record

    async def deleted_after_the_check(user, record_id):
        await allowed(user, record_id)
        await pool().execute("DELETE FROM records WHERE id = $1", record_id)

    monkeypatch.setattr(portal, "_own_record", deleted_after_the_check)
    reply = await demo.therapist.patch(f"/records/{made}", {"publish": True})
    assert reply.status_code == 404
    logged = await pool().fetch("SELECT action FROM audit_events WHERE object_id = $1", made)
    assert [r["action"] for r in logged] == ["record.created"]


async def test_the_full_sample_data_loads_completely(http, launch, monkeypatch) -> None:
    from app.config import get_settings
    from app.services.seed import dataset

    monkeypatch.setattr(get_settings(), "demo_data", "full")
    data = dataset()
    demo = await launch()
    clients = {
        c["display_name"]: c["id"] for c in (await demo.therapist.get("/me")).json()["clients"]
    }
    assert set(clients) == {c["display_name"] for c in data["clients"]}
    for client in data["clients"]:
        root = f"/clients/{clients[client['display_name']]}"
        lines = [line for s in client["sessions"] for line in s["utterances"]]
        shown = (await demo.therapist.get(f"{root}/evidence")).json()["evidence"]
        assert [e["text"] for e in shown] == [line["text"] for line in lines]
        assert [len(e["items"]) for e in shown] == [len(line["items"]) for line in lines]
        records = (await demo.therapist.get(f"{root}/records")).json()["records"]
        in_meetings = [record for record in records if record["meeting_id"]]
        assert len(in_meetings) == sum(len(m.get("records", [])) for m in client["meetings"])
    meetings = (await demo.therapist.get("/meetings")).json()["meetings"]
    assert len(meetings) == sum(len(c["meetings"]) for c in data["clients"])
    assert {m["status"] for m in meetings} == {"ended", "open", "upcoming", "missed", "cancelled"}

    # Every approved summary still quotes the lines it cites, and the notes are the therapist's.
    for meeting in (m for m in meetings if m["status"] == "ended"):
        room = f"/sessions/{meeting['session_id']}"
        summary = (await demo.therapist.get(f"{room}/summary")).json()
        stored = await pool().fetchval(
            "SELECT jsonb_array_length(items) FROM summaries WHERE session_id = $1",
            meeting["session_id"],
        )
        assert summary["status"] == "approved" and len(summary["items"]) == stored > 0
        assert (await demo.client.get(f"{room}/annotations")).status_code in (403, 404)
    assert "private" not in str((await demo.client.get("/meetings")).json())


async def test_no_table_is_open_to_a_hosts_own_web_api() -> None:
    rows = await pool().fetch(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity"
    )
    assert [r["tablename"] for r in rows] == []


def test_a_remote_database_is_always_encrypted() -> None:
    from app.db import connection

    remote = "postgresql://postgres.ref:pw@aws-0-x.pooler.supabase.com:5432/postgres"
    assert connection(remote) == {"dsn": remote, "ssl": "require"}
    assert connection("postgresql://postgres@127.0.0.1:5433/signmind").keys() == {"dsn"}
    with pytest.raises(RuntimeError, match="Session pooler"):
        connection(remote.replace(":5432", ":6543"))
