"""Reminders are for the patient: their own, and the ones their therapist sets."""

from datetime import UTC, datetime, timedelta

DUE = (datetime.now(UTC) + timedelta(days=2)).isoformat()


async def listed(actor, query=""):
    return {r["id"]: r for r in (await actor.get(f"/reminders{query}")).json()["reminders"]}


async def test_what_a_therapist_sets_reaches_the_patient(demo, launch):
    body = {
        "title": "How was the week?",
        "due_at": DUE,
        "client_id": demo.client_id,
        "kind": "check_in",
    }
    made = (await demo.therapist.post("/reminders", body)).json()
    assert made["client"]["display_name"] == "Jordan Vale"
    assert (made["kind"], made["mine"], made["done"]) == ("check_in", True, False)
    path = f"/reminders/{made['id']}"
    theirs = (await listed(demo.client))[made["id"]]
    assert theirs["set_by"] == "Dr. Mara Ellison" and not theirs["mine"]

    # The patient does it, and only the therapist takes it back.
    assert (await demo.therapist.patch(path, {"done": True})).status_code == 403
    assert (await demo.client.patch(path, {"done": True})).json()["done"] is True
    assert (await listed(demo.therapist, f"?client_id={demo.client_id}"))[made["id"]]["done"]
    assert (await demo.client.delete(path)).status_code == 403

    other = await launch()
    for actor in (other.client, other.therapist):
        assert made["id"] not in await listed(actor)
        assert (await actor.patch(path, {"done": True})).status_code in (403, 404)
        assert (await actor.delete(path)).status_code == 404
    assert (await other.therapist.post("/reminders", body)).status_code == 404
    assert (await demo.therapist.delete(path)).status_code == 204
    assert made["id"] not in await listed(demo.client)


async def test_a_patients_own_reminder_stays_theirs(demo):
    made = (await demo.client.post("/reminders", {"title": "Ask", "due_at": DUE})).json()
    path = f"/reminders/{made['id']}"
    assert (made["kind"], made["mine"]) == ("reminder", True)
    assert made["id"] not in await listed(demo.therapist)
    assert (await demo.client.patch(path, {"done": True})).json()["done"] is True
    assert (await demo.client.patch(path, {"done": False})).json()["done"] is False
    assert (await demo.client.delete(path)).status_code == 204
    assert made["id"] not in await listed(demo.client)


async def test_a_call_never_makes_a_reminder(demo, provider):
    before = await listed(demo.client)
    await demo.client.consent(live_processing=True, transcript_persistence=True)
    await demo.client.post(f"/sessions/{demo.session_id}/recognition/start")
    await provider.say("client", "Remind me to ask for the slides tomorrow.")
    assert (await demo.therapist.post(f"/sessions/{demo.session_id}/end")).status_code == 200
    assert await listed(demo.client) == before


async def test_reminders_are_checked(demo):
    for body in (
        {"title": "", "due_at": DUE},
        {"title": "x"},
        {"title": "x", "due_at": "2099-01-01T10:00:00"},
    ):
        assert (await demo.client.post("/reminders", body)).status_code == 422
    assert (await demo.therapist.post("/reminders", {"title": "x", "due_at": DUE})).json()["error"][
        "code"
    ] == "client_required"
    named = {"title": "x", "due_at": DUE, "client_id": demo.client_id}
    assert (await demo.client.post("/reminders", named)).status_code == 403
