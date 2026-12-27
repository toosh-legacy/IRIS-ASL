import asyncio

import pytest

from app import live as live_module
from app.db import pool
from app.live import registry
from app.models.contracts import Retrieval
from tests.conftest import settled

FELT = "I felt excluded during the team meeting."
FIXED = "I felt included during the team meeting."


async def begin(demo, **scopes: bool) -> None:
    await demo.client.consent(live_processing=True, **scopes)
    response = await demo.client.post(f"/sessions/{demo.session_id}/recognition/start")
    assert response.status_code == 200


async def say(demo, provider, text: str = FELT, final: bool = True) -> dict:
    await provider.say("client", text, final=final)
    return next(t for t in demo.live.transcripts.values() if t.text == text).model_dump()


async def rows(table: str, column: str, uid: str) -> int:
    return await pool().fetchval(f"SELECT count(*) FROM {table} WHERE {column} = $1", uid)


async def saved(demo, provider) -> dict:
    await begin(demo, transcript_persistence=True, memory_retrieval=True)
    line = await say(demo, provider)
    await settled(demo.live)
    kept = demo.live.transcripts[line["utterance_id"]].model_dump()
    assert kept["persisted"] and kept["verification"] == "confirmed"
    return kept


async def cite(demo, line: dict) -> str:
    """A note and an approved summary that both rest on the line."""
    uid = line["utterance_id"]
    note = await demo.therapist.post(
        f"/sessions/{demo.session_id}/annotations", {"body": f"re: {FELT}", "utterance_id": uid}
    )
    items = [
        {"id": "s1", "text": FELT, "source_utterance_ids": [uid], "origin": "evidence"},
        {"id": "s2", "text": "Keep going", "source_utterance_ids": [], "origin": "clinician"},
    ]
    await pool().execute(
        "INSERT INTO summaries (session_id, items, status, revision) VALUES ($1, $2, 'approved', 3)"
        " ON CONFLICT (session_id) DO UPDATE SET items = $2, status = 'approved', revision = 3",
        demo.session_id,
        items,
    )
    return note.json()["id"]


async def test_a_finished_line_is_saved_by_itself(demo, provider) -> None:
    await begin(demo, transcript_persistence=True)
    therapist = await demo.therapist.connect()
    await say(demo, provider, "I felt", final=False)
    line = await say(demo, provider)
    await settled(demo.live)
    listed = (await demo.therapist.get(f"/sessions/{demo.session_id}/transcript")).json()
    kept = {t["text"]: t["persisted"] for t in listed["transcripts"]}
    assert kept == {"I felt": False, FELT: True}
    row = await pool().fetchrow("SELECT * FROM utterances WHERE id = $1", line["utterance_id"])
    assert row["topic"] and row["approved_text"] == FELT and row["speaker"] == "client"
    assert await rows("context_items", "utterance_id", line["utterance_id"]) > 0
    ready = [e for e in await therapist.drain() if e.get("status") == "ready"]
    assert {i["verification"] for i in ready[-1]["context"]["items"]} == {"confirmed"}


async def test_nothing_is_saved_until_its_speaker_allows_it(demo, provider) -> None:
    await begin(demo)
    line = await say(demo, provider)
    await settled(demo.live)
    assert not demo.live.transcripts[line["utterance_id"]].persisted
    assert await rows("utterances", "id", line["utterance_id"]) == 0
    await demo.client.consent(transcript_persistence=True)
    await settled(demo.live)
    assert await rows("utterances", "id", line["utterance_id"]) == 1


async def test_ending_waits_for_the_last_line(demo, provider, monkeypatch) -> None:
    monkeypatch.setattr(live_module, "DEBOUNCE_S", 1000)
    await begin(demo, transcript_persistence=True)
    line = await say(demo, provider)
    assert (await demo.therapist.post(f"/sessions/{demo.session_id}/end")).status_code == 200
    row = await pool().fetchrow("SELECT * FROM utterances WHERE id = $1", line["utterance_id"])
    assert row["topic"] and row["approved_text"] == FELT


async def test_saving_an_old_line_keeps_the_newest_retrieval(demo, provider) -> None:
    await begin(demo)
    await say(demo, provider)
    await settled(demo.live)
    new = await say(demo, provider, "I was worried about the slides.")
    await settled(demo.live)
    await demo.client.consent(transcript_persistence=True)
    await settled(demo.live)
    assert all(t.persisted for t in demo.live.transcripts.values())
    assert demo.live.retrieval.for_utterance_id == new["utterance_id"]


async def test_only_the_speaker_changes_words(demo, provider) -> None:
    await begin(demo)
    line = await say(demo, provider)
    for action in ("correct", "retract"):
        assert (await demo.therapist.act(line, action, "x")).status_code == 403
    assert (await demo.therapist.delete(f"/utterances/{line['utterance_id']}")).status_code == 403
    gone = await demo.client.act(line, "confirm")
    assert gone.status_code == 422  # nothing has to be confirmed any more


async def test_revision_conflicts(demo, provider) -> None:
    await begin(demo, transcript_persistence=True)
    line = await say(demo, provider)
    results = await asyncio.gather(
        *(demo.client.act(line, "correct", f"Version {n}.") for n in range(4))
    )
    assert sorted(r.status_code for r in results) == [200, 409, 409, 409]
    winner = next(r.json() for r in results if r.status_code == 200)
    stored = await pool().fetchrow(
        "SELECT approved_text, revision, corrected FROM utterances WHERE id = $1",
        line["utterance_id"],
    )
    assert tuple(stored) == (winner["text"], winner["revision"], True)
    assert (await demo.client.act(line, "correct", "x")).json()["error"]["code"] == "stale_revision"
    assert (await demo.client.act(winner, "correct")).status_code == 422
    open_line = await say(demo, provider, "Not done", final=False)
    assert (await demo.client.act(open_line, "correct", "x")).json()["error"][
        "code"
    ] == "not_settled"


async def test_correcting_saved_line_replaces_everything_derived(demo, provider) -> None:
    line = await saved(demo, provider)
    note = await cite(demo, line)
    uid = line["utterance_id"]
    fixed = (await demo.client.act(line, "correct", FIXED)).json()
    assert fixed["state"] == "corrected" and fixed["revision"] == line["revision"] + 1
    items = await pool().fetch("SELECT * FROM context_items WHERE utterance_id = $1", uid)
    assert items and all(
        i["source_revision"] == fixed["revision"] and i["source_span"] in FIXED for i in items
    )
    summary = await pool().fetchrow(
        "SELECT * FROM summaries WHERE session_id = $1", demo.session_id
    )
    assert summary["status"] == "draft" and [i["id"] for i in summary["items"]] == ["s2"]
    status = await pool().fetchval("SELECT status FROM annotations WHERE id = $1", note)
    assert status == "source_withdrawn"


@pytest.mark.parametrize("how", ["delete", "retract", "revoke"])
async def test_purge_leaves_no_trace(demo, provider, how) -> None:
    line = await saved(demo, provider)
    note = await cite(demo, line)
    uid = line["utterance_id"]
    therapist = await demo.therapist.connect()
    if how == "delete":
        assert (await demo.client.delete(f"/utterances/{uid}")).status_code == 204
        await therapist.until("transcript.removed", utterance_id=uid)
        assert (await demo.client.delete(f"/utterances/{uid}")).status_code == 404
    elif how == "retract":
        gone = (await demo.client.act(line, "retract")).json()
        assert (gone["state"], gone["text"], gone["persisted"]) == ("retracted", "", False)
        await therapist.until("transcript.updated")
        again = await demo.client.act(gone, "correct", "back")
        assert again.json()["error"]["code"] == "retracted"
    else:
        await demo.client.consent(transcript_persistence=False)
        changed = await therapist.until("transcript.updated")
        assert changed["transcript"]["persisted"] is False
    if how != "revoke":
        await therapist.until("context.updated", status="removed", utterance_id=uid)
    await therapist.until("graph.updated")

    assert await rows("utterances", "id", uid) == 0
    assert await rows("context_items", "utterance_id", uid) == 0
    summary = await pool().fetchrow(
        "SELECT * FROM summaries WHERE session_id = $1", demo.session_id
    )
    assert summary["status"] == "draft" and summary["revision"] == 4
    assert FELT not in str(summary["items"])
    annotation = await pool().fetchrow("SELECT * FROM annotations WHERE id = $1", note)
    assert (annotation["body"], annotation["status"]) == ("", "source_withdrawn")
    edit = await demo.therapist.patch(f"/annotations/{note}", {"body": "x"})
    assert edit.status_code == 409
    audit = await pool().fetch("SELECT * FROM audit_events WHERE org_id = $1", demo.live.org_id)
    assert audit and "excluded" not in str([dict(a) for a in audit])


async def test_provider_cannot_resurrect_a_deleted_or_corrected_line(demo, provider) -> None:
    await begin(demo)
    await provider.say("client", "I felt", key="a", final=False)
    line = demo.live.ordered_transcripts()[0].model_dump()
    await demo.client.delete(f"/utterances/{line['utterance_id']}")
    await provider.say("client", FELT, key="a")
    assert demo.live.transcripts == {}


async def test_reload_from_database_does_not_resurrect(demo, provider) -> None:
    line = await saved(demo, provider)
    kept = await say(demo, provider, "I was worried about the slides.")
    await settled(demo.live)
    assert demo.live.transcripts[kept["utterance_id"]].persisted
    await demo.client.act(line, "retract")
    await registry.evict(demo.session_id)
    listed = (await demo.client.get(f"/sessions/{demo.session_id}/transcript")).json()
    assert [t["text"] for t in listed["transcripts"]] == ["I was worried about the slides."]
    assert (await demo.client.act(line, "correct", "x")).status_code == 404
    snapshot = (await demo.therapist.connect()).events[0]
    assert snapshot["therapist"]["contexts"][0]["items"]


async def test_purge_reaches_other_live_sessions(demo, provider) -> None:
    """A record on screen in the current session disappears when it is purged elsewhere."""
    await begin(demo, memory_retrieval=True)
    await say(demo, provider)
    await settled(demo.live)
    old = next(r for r in demo.live.retrieval.results if "excluded" in r.quote)
    therapist = await demo.therapist.connect()
    await demo.client.delete(f"/utterances/{old.utterance_id}")
    shown = (await therapist.until("retrieval.updated"))["retrieval"]["results"]
    assert old.utterance_id not in {r["utterance_id"] for r in shown}


async def test_purge_during_retrieval_is_not_published(demo, provider, monkeypatch) -> None:
    real, gate, calls = live_module.retrieve, asyncio.Event(), []

    async def slow(conn, **kwargs) -> Retrieval:
        result = await real(conn, **kwargs)
        calls.append({r.utterance_id for r in result.results})
        if len(calls) == 1:
            await gate.wait()
        return result

    monkeypatch.setattr(live_module, "retrieve", slow)
    therapist = await demo.therapist.connect()
    await begin(demo, memory_retrieval=True)
    await say(demo, provider)
    async with asyncio.timeout(5):
        while not calls:
            await asyncio.sleep(0.005)
    victim = next(iter(calls[0]))
    await demo.client.delete(f"/utterances/{victim}")
    gate.set()
    await settled(demo.live)
    shown = [e for e in await therapist.drain() if e["type"] == "retrieval.updated"]
    assert len(calls) == 2 and shown
    assert victim not in str(shown)


async def test_revoking_memory_retrieval_hides_that_session(demo, provider) -> None:
    await begin(demo, memory_retrieval=True)
    await say(demo, provider)
    await settled(demo.live)
    old = next(r for r in demo.live.retrieval.results if "excluded" in r.quote)
    therapist = await demo.therapist.connect()
    response = await demo.client.post(
        f"/sessions/{old.session_id}/consent", {"scopes": {"memory_retrieval": False}}
    )
    assert response.json()["scopes"]["memory_retrieval"] is False
    shown = (await therapist.until("retrieval.updated"))["retrieval"]["results"]
    assert old.session_id not in {r["session_id"] for r in shown}
    query = {"query": "excluded materials interpreter", "source": "typed"}
    found = await demo.therapist.post(f"/clients/{demo.client_id}/memory/search", query)
    assert old.utterance_id not in found.text
    assert await rows("utterances", "id", old.utterance_id) == 1


async def test_correcting_while_stopped_saves_without_deriving(demo, provider) -> None:
    line = await saved(demo, provider)
    await demo.client.post(f"/sessions/{demo.session_id}/recognition/stop")
    therapist = await demo.therapist.connect()
    fixed = (await demo.client.act(line, "correct", FIXED)).json()
    seen = await therapist.drain()
    assert not [e for e in seen if e["type"] == "context.updated" and e["status"] != "removed"]
    assert not demo.live.contexts
    stored = await pool().fetchval(
        "SELECT source_revision FROM context_items WHERE utterance_id = $1", line["utterance_id"]
    )
    assert stored == fixed["revision"]


async def test_consent_history_is_versioned(demo) -> None:
    first = await demo.client.consent(live_processing=True, memory_retrieval=True)
    same = await demo.client.consent(live_processing=True)
    last = await demo.client.consent(live_processing=False)
    assert [first["version"], same["version"], last["version"]] == [1, 1, 2]
    assert last["scopes"]["memory_retrieval"] is True
    theirs = (await demo.therapist.get(f"/sessions/{demo.session_id}")).json()["consents"]
    assert not any(next(c for c in theirs if c["role"] == "therapist")["scopes"].values())
