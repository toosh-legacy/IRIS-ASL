"""A therapist adds a patient; the patient lets themselves in with a one-time link."""

from datetime import UTC, datetime

import pytest

from app.config import get_settings
from app.db import pool


@pytest.fixture
def passwords(monkeypatch):
    monkeypatch.setattr(get_settings(), "auth_mode", "password")


def bearer(result) -> dict[str, str]:
    return {"Authorization": f"Bearer {result.json()['token']}"}


async def test_a_new_patient_can_be_added_invited_and_met(http, demo) -> None:
    added = await demo.therapist.post("/clients", {"display_name": "  Ravi Example "})
    assert added.status_code == 200
    invite = added.json()
    client = invite["client"]
    assert client["display_name"] == "Ravi Example"
    me = (await demo.therapist.get("/me")).json()
    assert client in me["clients"] and me["waiting"] == [client["id"]]
    stored = await pool().fetchval(
        "SELECT code_hash FROM invites WHERE client_id = $1", client["id"]
    )
    assert invite["code"] not in stored

    offer = await http.post("/invites/look", json={"code": invite["code"]})
    assert offer.json() == {
        "display_name": "Ravi Example",
        "therapist_name": me["user"]["display_name"],
        "needs_password": False,
    }
    accepted = await http.post("/invites/accept", json={"code": invite["code"]})
    assert accepted.status_code == 200 and accepted.json()["user"]["role"] == "client"
    for path in ("look", "accept"):  # once only
        again = await http.post(f"/invites/{path}", json={"code": invite["code"]})
        assert again.status_code == 404
    assert (await demo.therapist.get("/me")).json()["waiting"] == []

    # The new patient sees only themselves, and the two can meet.
    mine = (await http.get("/me", headers=bearer(accepted))).json()
    assert mine["clients"] == [client] and mine["waiting"] == []
    other = await http.get(f"/clients/{demo.client_id}/records", headers=bearer(accepted))
    assert other.status_code == 404
    meeting = await demo.therapist.post(
        "/meetings",
        {
            "client_id": client["id"],
            "title": "First meeting",
            "starts_at": datetime.now(UTC).isoformat(),
        },
    )
    joined = [
        await demo.therapist.post(f"/meetings/{meeting.json()['id']}/join", {}),
        await http.post(
            f"/meetings/{meeting.json()['id']}/join", json={}, headers=bearer(accepted)
        ),
    ]
    assert [r.status_code for r in joined] == [200, 200]


async def test_a_newer_or_expired_link_stops_the_old_one(http, demo) -> None:
    first = (await demo.therapist.post("/clients", {"display_name": "Ravi"})).json()
    second = (await demo.therapist.post(f"/clients/{first['client']['id']}/invite", {})).json()

    async def look(code: str) -> int:
        return (await http.post("/invites/look", json={"code": code})).status_code

    assert [await look(first["code"]), await look(second["code"])] == [404, 200]
    await pool().execute(
        "UPDATE invites SET expires_at = now() WHERE client_id = $1", first["client"]["id"]
    )
    assert await look(second["code"]) == 404
    assert (await http.post("/invites/accept", json={"code": second["code"]})).status_code == 404


async def test_with_passwords_the_patient_makes_their_own_sign_in(http, demo, passwords) -> None:
    async def add(name: str) -> dict:
        return (await demo.therapist.post("/clients", {"display_name": name})).json()

    async def accept(code: str, **extra):
        return await http.post("/invites/accept", json={"code": code, **extra})

    one, two = await add("One"), await add("Two")
    assert (await accept(one["code"])).status_code == 422
    short = await accept(one["code"], email="one@example.test", password="short")
    assert short.status_code == 422
    # A refusal does not use the link up. Spaces in a password are part of it.
    done = await accept(one["code"], email=" One@Example.test ", password=" ten chars ")
    assert done.status_code == 200
    signed_in = await http.post(
        "/auth/login", json={"email": "one@example.test", "password": " ten chars "}
    )
    assert signed_in.status_code == 200
    assert signed_in.json()["user"] == done.json()["user"]

    taken = await accept(two["code"], email="ONE@example.test", password="long enough")
    assert taken.status_code == 409 and taken.json()["error"]["code"] == "email_taken"
    assert (await http.post("/invites/look", json={"code": two["code"]})).status_code == 200
    again = await demo.therapist.post(f"/clients/{one['client']['id']}/invite", {})
    assert again.status_code == 409 and again.json()["error"]["code"] == "has_account"


async def test_only_therapists_add_patients(http, demo) -> None:
    assert (await demo.client.post("/clients", {"display_name": "X"})).status_code == 403
    assert (await http.post("/clients", json={"display_name": "X"})).status_code == 401
    assert (await demo.therapist.post("/clients", {"display_name": "  "})).status_code == 422
