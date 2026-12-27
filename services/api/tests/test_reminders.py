from datetime import UTC, datetime, timedelta

DUE = (datetime.now(UTC) + timedelta(days=2)).isoformat()


async def listed(actor, query=""):
    return (await actor.get(f"/reminders{query}")).json()["reminders"]


async def test_a_reminder_is_only_ever_its_authors(demo, launch):
    body = {"title": "Send the form", "due_at": DUE, "client_id": demo.client_id}
    made = (await demo.therapist.post("/reminders", body)).json()
    assert made["client"]["display_name"] == "Jordan Vale" and not made["done"]
    assert made["id"] in {r["id"] for r in await listed(demo.therapist)}
    about = await listed(demo.therapist, f"?client_id={demo.client_id}")
    assert made["id"] in {r["id"] for r in about}

    other = await launch()
    for actor in (demo.client, other.therapist):
        assert made["id"] not in {r["id"] for r in await listed(actor)}
        path = f"/reminders/{made['id']}"
        assert (await actor.call("PATCH", path, {"done": True})).status_code == 404
        assert (await actor.call("DELETE", path, None)).status_code == 404
    foreign = await other.therapist.post("/reminders", body)
    assert foreign.status_code == 404


async def test_a_reminder_can_be_ticked_off_put_back_and_deleted(demo):
    made = (await demo.client.post("/reminders", {"title": "Ask", "due_at": DUE})).json()
    path = f"/reminders/{made['id']}"
    assert made["client"] is None
    assert (await demo.client.call("PATCH", path, {"done": True})).json()["done"] is True
    assert (await demo.client.call("PATCH", path, {"done": False})).json()["done"] is False
    assert (await demo.client.delete(path)).status_code == 204
    assert made["id"] not in {r["id"] for r in await listed(demo.client)}


async def test_reminders_are_checked(demo):
    for body in (
        {"title": "", "due_at": DUE},
        {"title": "x"},
        {"title": "x", "due_at": "2099-01-01T10:00:00"},
    ):
        assert (await demo.client.post("/reminders", body)).status_code == 422
    # Only a therapist can say which patient one is about.
    named = {"title": "x", "due_at": DUE, "client_id": demo.client_id}
    assert (await demo.client.post("/reminders", named)).status_code == 403
