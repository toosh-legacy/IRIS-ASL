"""Retrieval, threads and summary through the real API and database."""

import asyncio
import hashlib
import sys
from pathlib import Path
from typing import Any

import pytest

from app import db
from app.models.contracts import Retrieval
from app.pipeline.lexicon import concepts
from app.pipeline.retrieve import retrieve
from app.providers import Phrase, ProviderUpdate, embedding
from app.services.retention import index_quietly
from tests.conftest import Actor, Demo, FakeProvider, settled

C1 = "Today I felt relieved because a colleague shared the slides ahead of time."
EXCLUDED = (
    "I felt excluded when I could not see the materials and the interpreter at the same time."
)
VACATION = "I am planning a vacation."


async def ready(demo: Demo, provider: FakeProvider, *texts: str) -> list[dict[str, Any]]:
    """The client signs these lines; returns them once their context exists."""
    await demo.client.consent(
        live_processing=True, transcript_persistence=True, memory_retrieval=True
    )
    started = await demo.client.post(f"/sessions/{demo.session_id}/recognition/start")
    assert started.status_code == 200, started.text
    for text in texts:
        await provider.say("client", text)
    await settled(demo.live)
    assert len(demo.live.contexts) == len(texts)
    return [t.model_dump() for t in demo.live.ordered_transcripts()]


async def ok(response: Any) -> Any:
    assert response.status_code == 200, response.text
    return response.json()


async def search(actor: Actor, client_id: str, query: str) -> Retrieval:
    """Retrieval by words alone, as the assistant uses it."""
    async with db.pool().acquire() as conn:
        return await retrieve(
            conn,
            org_id=await conn.fetchval("SELECT org_id FROM clients WHERE id = $1", client_id),
            client_id=client_id,
            exclude_session_id=None,
            exclude_utterance_id=None,
            text=query,
            topic=None,
            user_id=actor.user["id"],
            limit=5,
        )


async def related(demo: Demo, line: dict[str, Any]) -> dict[str, Any]:
    """What the call would show now for this line."""
    uid = line["utterance_id"]
    context = demo.live.contexts[uid]
    return (await demo.live._retrieve(demo.live.transcripts[uid], context.topic)).model_dump()


async def test_related_records_explain_themselves(demo, provider):
    [line] = await ready(demo, provider, C1)
    found = await related(demo, line)
    assert found["ranking_mode"] == "lexical" and found["source_revision"] == line["revision"]
    assert len(found["results"]) == 3
    assert VACATION not in [r["quote"] for r in found["results"]]
    excluded = next(r for r in found["results"] if r["quote"] == EXCLUDED)
    assert excluded["contrast"] is True
    assert "Same topic: Workplace communication." in excluded["reason"]
    assert [f["value"] for f in excluded["feelings"]] == ["Excluded"]
    stopped = next(r for r in found["results"] if r["quote"].startswith("I stopped"))
    assert stopped["contrast"] is False


async def test_earlier_sessions_need_this_sessions_permission(demo, provider):
    """What the switch says at setup: without it, the therapist sees nothing from before."""
    await demo.client.consent(live_processing=True, transcript_persistence=True)
    await demo.client.post(f"/sessions/{demo.session_id}/recognition/start")
    await provider.say("client", C1)

    async def settle() -> None:
        async with asyncio.timeout(5):
            while not demo.live.contexts or demo.live.jobs:
                await asyncio.sleep(0.01)

    async def shown() -> tuple[int, int]:
        await settle()
        line = demo.live.ordered_transcripts()[0].model_dump()
        live = demo.live.retrieval.results if demo.live.retrieval else []
        return len(live), len((await related(demo, line))["results"])

    assert await shown() == (0, 0)
    await demo.client.consent(memory_retrieval=True)
    assert await shown() == (3, 3)
    await demo.client.consent(memory_retrieval=False)
    assert await shown() == (0, 0)


async def test_unrelated_lines_show_nothing(demo, provider):
    [line] = await ready(demo, provider, "I bought a new bicycle.")
    assert (await related(demo, line))["results"] == []


async def test_dismissing_hides_one_pair_and_keeps_the_evidence(demo, provider):
    [line] = await ready(demo, provider, C1)
    gone = (await related(demo, line))["results"][0]["utterance_id"]
    body = {"from_utterance_id": line["utterance_id"], "to_utterance_id": gone}
    path = f"/sessions/{demo.session_id}/related/dismiss"
    for _ in range(2):
        assert (await demo.therapist.post(path, body)).status_code == 204
    assert gone not in [r["utterance_id"] for r in (await related(demo, line))["results"]]
    evidence = await ok(await demo.therapist.get(f"/clients/{demo.client_id}/evidence"))
    assert gone in [e["utterance_id"] for e in evidence["evidence"]]
    unknown = {**body, "to_utterance_id": "utt_missing"}
    assert (await demo.therapist.post(path, unknown)).status_code == 404


async def test_feelings_are_threaded_across_meetings_for_the_therapist(demo):
    base = f"/clients/{demo.client_id}"
    found = await ok(await demo.therapist.get(f"{base}/threads"))
    evidence = (await ok(await demo.therapist.get(f"{base}/evidence")))["evidence"]
    lines = {e["utterance_id"]: e for e in evidence}
    assert found["families"]
    for family in found["families"]:
        for m in family["mentions"]:
            assert m["value"] in {i["value"] for i in lines[m["utterance_id"]]["items"]}
    for link in found["links"]:
        then, now = lines[link["from_utterance_id"]], lines[link["to_utterance_id"]]
        assert then["session_id"] != now["session_id"]
        assert then["occurred_at"] < now["occurred_at"]


async def test_a_link_between_meetings_can_be_dismissed(demo):
    async def links() -> list[dict[str, Any]]:
        found = await ok(await demo.therapist.get(f"/clients/{demo.client_id}/threads"))
        return found["links"]

    before = await links()
    ends = {k: before[0][k] for k in ("from_utterance_id", "to_utterance_id")}
    evidence = await ok(await demo.therapist.get(f"/clients/{demo.client_id}/evidence"))
    sessions = {e["utterance_id"]: e["session_id"] for e in evidence["evidence"]}
    # A dismissal is filed under the later line.
    body = {
        "from_utterance_id": ends["to_utterance_id"],
        "to_utterance_id": ends["from_utterance_id"],
    }
    path = f"/sessions/{sessions[ends['to_utterance_id']]}/related/dismiss"
    answer = await demo.therapist.post(path, body)
    assert answer.status_code == 204, answer.text
    assert ends not in [{k: link[k] for k in ends} for link in await links()]


async def test_search_is_scoped(demo):
    query = "When did I feel left out of meetings?"
    assert (await search(demo.therapist, demo.client_id, query)).results[0].quote == EXCLUDED
    assert (await search(demo.therapist, demo.client_id, "vacation planning")).results == []
    assert (await search(demo.therapist, demo.client_id, "my cat is sick")).results == []


async def test_the_client_gets_quotes_without_analysis(demo):
    evidence = await ok(await demo.client.get(f"/clients/{demo.client_id}/evidence"))
    assert EXCLUDED in [e["text"] for e in evidence["evidence"]]
    assert all(e["items"] == [] and e["topic"] is None for e in evidence["evidence"])


@pytest.mark.parametrize(
    "path",
    [
        "/sessions/{s}/reading",
        "/sessions/{s}/summary",
        "/clients/{c}/threads",
        "/clients/{c}/story",
        "/clients/{c}/insights",
    ],
)
async def test_analysis_is_for_the_therapist(demo, launch, path):
    route = path.format(s=demo.session_id, c=demo.client_id)
    assert (await demo.client.get(route)).status_code == 403
    stranger = await launch()
    assert (await stranger.therapist.get(route)).status_code == 404


@pytest.mark.parametrize("scope", ["memory_retrieval", "transcript_persistence"])
async def test_withdrawn_consent_removes_a_session_from_history(demo, provider, scope):
    [line] = await ready(demo, provider, C1)
    past = next(r for r in (await related(demo, line))["results"] if r["quote"] == EXCLUDED)
    answer = await demo.client.post(
        f"/sessions/{past['session_id']}/consent", {"scopes": {scope: False}}
    )
    assert answer.status_code == 200, answer.text
    demo.live.retrieval = None
    assert EXCLUDED not in [r["quote"] for r in (await related(demo, line))["results"]]
    found = await search(demo.therapist, demo.client_id, "excluded")
    assert EXCLUDED not in [r.quote for r in found.results]
    for path in ("story", "threads", "evidence"):
        answer = await demo.therapist.get(f"/clients/{demo.client_id}/{path}")
        assert EXCLUDED not in answer.text


# --- Summary ---


async def test_summary_cites_only_lines_that_are_still_there(demo, provider):
    first, second = await ready(demo, provider, C1, "I stopped asking for the slides early.")
    path = f"/sessions/{demo.session_id}/summary"
    assert (await demo.client.delete(f"/utterances/{second['utterance_id']}")).status_code == 204
    draft = await ok(await demo.therapist.get(path))
    assert draft["status"] == "draft"
    assert {i for item in draft["items"] for i in item["source_utterance_ids"]} == {
        first["utterance_id"]
    }
    assert any("“I felt relieved”" in i["text"] for i in draft["items"])
    evidence, note = draft["items"][-1], {
        "id": "mine",
        "text": "Discuss slides next time.",
        "source_utterance_ids": [],
        "origin": "clinician",
    }  # fmt: skip

    async def save(revision: int, *items: dict[str, Any]) -> Any:
        body = {"items": items, "status": "approved", "expected_revision": revision}
        return await demo.therapist.patch(path, body)

    bad = {**evidence, "source_utterance_ids": [second["utterance_id"]]}
    assert (await save(draft["revision"], bad)).json()["error"]["code"] == "invalid_citation"
    misquote = {**evidence, "text": "Client: “I felt angry”"}
    assert (await save(draft["revision"], misquote)).json()["error"]["code"] == "quote_mismatch"
    saved = await ok(await save(draft["revision"], evidence, note))
    assert (saved["status"], saved["revision"]) == ("approved", draft["revision"] + 1)
    assert [i["origin"] for i in saved["items"]] == ["evidence", "clinician"]
    assert (await save(draft["revision"], note)).status_code == 409
    assert await ok(await demo.therapist.get(path)) == saved

    claim = {**evidence, "text": "Client is getting better."}
    relabelled = await ok(await save(saved["revision"], claim, note))
    assert [i["origin"] for i in relabelled["items"]] == ["clinician", "clinician"]

    gone = await demo.client.delete(f"/utterances/{first['utterance_id']}")
    assert gone.status_code == 204
    left = await ok(await demo.therapist.get(path))
    assert [i["text"] for i in left["items"]] == [note["text"]]


# --- Embeddings ---


class FakeEmbedder:
    """Hashed bag of ideas: deterministic, and close when texts share ideas."""

    def __init__(self, model: str, dims: int = 64) -> None:
        self.model, self.dims, self.down = model, dims, False

    async def embed(self, text: str) -> list[float]:
        if self.down:
            raise embedding.EmbeddingUnavailable
        vector = [0.0] * self.dims
        for idea in concepts(text):
            vector[int(hashlib.sha256(idea.encode()).hexdigest(), 16) % self.dims] += 1.0
        return vector if any(vector) else [1.0] * self.dims


def test_the_embedded_database_is_spared_vectors_it_would_crash_on(monkeypatch, tmp_path) -> None:
    old, new = tmp_path / "old", tmp_path / "new"
    old.write_text("flags : fpu avx2 fma")
    new.write_text("flags : fpu avx2 avx512f")
    monkeypatch.setenv("SIGNMIND_PG_DIR", str(tmp_path))
    (tmp_path / "port").write_text("5433")
    settings = embedding.get_settings()
    monkeypatch.setattr(settings, "database_url", "postgresql://postgres@127.0.0.1:5433/x")
    assert not embedding.can_compare(old) and embedding.can_compare(new)
    assert embedding.can_compare(tmp_path / "not-linux")
    monkeypatch.setattr(settings, "embedding_provider", "openai-compatible")
    monkeypatch.setattr(settings, "embedding_base_url", "http://embeddings.test/v1")
    monkeypatch.setattr(settings, "embedding_model", "m")
    monkeypatch.setattr(embedding, "can_compare", lambda: False)
    assert embedding.get_embedder() is None
    monkeypatch.undo()
    monkeypatch.setattr(settings, "database_url", "postgresql://u:p@db.example.test:5432/x")
    assert embedding.can_compare(old)


@pytest.mark.skipif(
    sys.platform == "linux" and "avx512f" not in Path("/proc/cpuinfo").read_text(),
    reason="the embedded pgvector for Linux needs AVX-512, and crashes without it",
)
async def test_vectors_help_ranking_and_models_never_mix(launch, monkeypatch):
    first = FakeEmbedder("model-a")
    monkeypatch.setattr(embedding, "get_embedder", lambda: first)
    demo = await launch()

    async def ask(query: str) -> Retrieval:
        return await search(demo.therapist, demo.client_id, query)

    found = await ask("excluded, materials, interpreter")
    assert found.ranking_mode == "hybrid_vector" and found.results[0].quote == EXCLUDED

    # Same size, other model: the stored vectors must be ignored, not compared.
    second = FakeEmbedder("model-b")
    monkeypatch.setattr(embedding, "get_embedder", lambda: second)
    row = await db.pool().fetchrow("SELECT * FROM utterances WHERE approved_text = $1"
                                   " AND client_id = $2", EXCLUDED, demo.client_id)  # fmt: skip
    found = await ask("excluded, materials, interpreter")
    assert found.results[0].quote == EXCLUDED
    async with db.pool().acquire() as conn:
        await index_quietly(conn, row["id"], row["revision"], row["approved_text"], row["topic"])
    models = await db.pool().fetch(
        "SELECT model FROM embeddings WHERE utterance_id = $1 ORDER BY model", row["id"]
    )
    assert [m["model"] for m in models] == ["model-a", "model-b"]

    # Same name, other size: ranking continues without the unusable vectors.
    monkeypatch.setattr(embedding, "get_embedder", lambda: FakeEmbedder("model-a", 8))
    assert (await ask("excluded")).results[0].quote == EXCLUDED

    second.down = True
    monkeypatch.setattr(embedding, "get_embedder", lambda: second)
    assert (await ask("excluded")).ranking_mode == "lexical"


async def test_a_doubtful_caption_is_marked_after_it_was_saved(demo, provider):
    [line] = await ready(demo, provider, "I felt hopeless.")
    phrase = Phrase(f"i{provider.clock}:0", line["text"], 0, 900, "final", True, unsure=True)
    await provider.emits[provider.latest["client"]](ProviderUpdate(phrases=[phrase]))
    async with asyncio.timeout(5):
        while not await db.pool().fetchval(
            "SELECT unsure FROM utterances WHERE id = $1", line["utterance_id"]
        ):
            await asyncio.sleep(0.01)
    [marked] = demo.live.ordered_transcripts()
    assert marked.unsure and marked.persisted and marked.revision == line["revision"]
    assert line["utterance_id"] in demo.live.contexts  # nothing derived from it was thrown away
