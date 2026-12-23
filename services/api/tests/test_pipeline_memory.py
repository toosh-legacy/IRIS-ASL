"""Retrieval, graph, summary and signed search through the real API and database."""

import asyncio
import hashlib
import sys
from pathlib import Path
from typing import Any

import pytest

from app import db, providers
from app.pipeline.lexicon import concepts
from app.providers import ProviderError, embedding
from app.services.retention import index_quietly
from tests.conftest import Demo, FakeProvider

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
    async with asyncio.timeout(5):
        while len(demo.live.contexts) < len(texts) or demo.live.jobs:
            await asyncio.sleep(0.01)
    return [t.model_dump() for t in demo.live.ordered_transcripts()]


async def ok(response: Any) -> Any:
    assert response.status_code == 200, response.text
    return response.json()


async def search(actor: Any, client_id: str, query: str) -> list[dict[str, Any]]:
    body = {"query": query, "source": "typed", "confirmed": True}
    found = await ok(await actor.post(f"/clients/{client_id}/memory/search", body))
    return found["results"]


async def related(demo: Demo, line: dict[str, Any]) -> dict[str, Any]:
    path = f"/sessions/{demo.session_id}/related?utterance_id={line['utterance_id']}"
    return await ok(await demo.therapist.get(path))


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

    async def shown() -> tuple[int, int, int]:
        await settle()
        line = demo.live.ordered_transcripts()[0].model_dump()
        graph = await ok(await demo.therapist.get(f"/sessions/{demo.session_id}/graph"))
        live = demo.live.retrieval.results if demo.live.retrieval else []
        return len(live), len((await related(demo, line))["results"]), len(graph["evidence"])

    assert await shown() == (0, 0, 1)
    await demo.client.consent(memory_retrieval=True)
    assert await shown() == (3, 3, 4)
    await demo.client.consent(memory_retrieval=False)
    assert await shown() == (0, 0, 1)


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
    graph = await ok(await demo.therapist.get(f"/sessions/{demo.session_id}/graph"))
    assert not [
        e
        for e in graph["edges"]
        if e["kind"] == "related_topic" and gone in e["source_utterance_ids"]
    ]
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


async def test_a_pair_in_the_history_graph_can_be_dismissed(demo):
    path = f"/clients/{demo.client_id}/graph"

    async def pairs() -> list[dict[str, Any]]:
        graph = await ok(await demo.therapist.get(path))
        return [e for e in graph["edges"] if e["kind"] == "related_topic"]

    before = await pairs()
    graph = await ok(await demo.therapist.get(path))
    later, earlier = before[0]["source_utterance_ids"]
    session = graph["evidence"][later]["session_id"]
    assert graph["evidence"][earlier]["occurred_at"] < graph["evidence"][later]["occurred_at"]
    body = {"from_utterance_id": later, "to_utterance_id": earlier}
    answer = await demo.therapist.post(f"/sessions/{session}/related/dismiss", body)
    assert answer.status_code == 204, answer.text
    assert [e["id"] for e in await pairs()] == [e["id"] for e in before[1:]]


async def test_search_is_scoped_and_confirmed(demo):
    query = "When did I feel left out of meetings?"
    results = await search(demo.therapist, demo.client_id, query)
    assert results[0]["quote"] == EXCLUDED
    assert await search(demo.therapist, demo.client_id, "vacation planning") == []
    assert await search(demo.therapist, demo.client_id, "my cat is sick") == []
    body = {"query": query, "source": "asl", "confirmed": False}
    refused = await demo.therapist.post(f"/clients/{demo.client_id}/memory/search", body)
    assert refused.status_code == 422
    assert refused.json()["error"]["code"] == "query_not_confirmed"


async def test_the_client_gets_quotes_without_analysis(demo):
    results = await search(demo.client, demo.client_id, "When did I feel left out of meetings?")
    assert results[0]["quote"] == EXCLUDED
    for r in results:
        assert (r["topic"], r["feelings"], r["matched_terms"], r["contrast"]) == (
            None,
            [],
            [],
            False,
        )
        assert "topic" not in r["reason"].lower() and "feeling" not in r["reason"].lower()
    evidence = await ok(await demo.client.get(f"/clients/{demo.client_id}/evidence"))
    assert evidence["evidence"]
    assert all(e["items"] == [] and e["topic"] is None for e in evidence["evidence"])


@pytest.mark.parametrize(
    "path",
    [
        "/sessions/{s}/related",
        "/sessions/{s}/graph",
        "/sessions/{s}/summary",
        "/clients/{c}/graph",
        "/clients/{c}/compare",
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
    assert EXCLUDED not in [
        r["quote"] for r in await search(demo.therapist, demo.client_id, "excluded")
    ]
    for path in ("graph", "compare", "evidence"):
        answer = await demo.therapist.get(f"/clients/{demo.client_id}/{path}")
        assert EXCLUDED not in answer.text


def assert_sound(graph: dict[str, Any]) -> None:
    nodes = {n["id"] for n in graph["nodes"]}
    assert len(nodes) == len(graph["nodes"])
    for e in graph["edges"]:
        assert e["source"] in nodes and e["target"] in nodes
        assert e["source_utterance_ids"]
        assert set(e["source_utterance_ids"]) <= graph["evidence"].keys()
        assert "caus" not in e["kind"]
    for n in graph["nodes"]:
        assert set(n["source_utterance_ids"]) <= graph["evidence"].keys()


async def test_session_graph_connects_now_to_then(demo, provider):
    text = "My colleague was nervous. I want to keep attending the team meetings."
    first, second = await ready(demo, provider, C1, text)
    note = {"body": "Asked about slides", "kind": "observation"}
    body = {**note, "utterance_id": first["utterance_id"]}
    path = f"/sessions/{demo.session_id}"
    assert (await demo.therapist.post(f"{path}/annotations", body)).status_code in (200, 201)
    graph = await ok(await demo.therapist.get(f"{path}/graph"))
    assert_sound(graph)
    assert graph == await ok(await demo.therapist.get(f"{path}/graph"))
    by_kind: dict[str, list[dict[str, Any]]] = {}
    for n in graph["nodes"]:
        by_kind.setdefault(n["kind"], []).append(n)
    feelings = {(n["label"], n["status"]) for n in by_kind["reported_feeling"]}
    assert {("Relieved", "candidate"), ("Excluded", "confirmed")} <= feelings
    assert "Nervous" not in {label for label, _ in feelings}
    assert [n["label"] for n in by_kind["clinician_observation"]] == ["Asked about slides"]
    assert by_kind["patient_goal"][0]["source_utterance_ids"] == [second["utterance_id"]]
    linked = [e for e in graph["edges"] if e["kind"] == "related_topic"]
    assert {first["utterance_id"]} <= {e["source_utterance_ids"][0] for e in linked}
    assert VACATION not in str(graph)


async def test_client_graph_is_approved_only_and_filters(demo, provider):
    await ready(demo, provider, C1)
    path = f"/clients/{demo.client_id}/graph"
    graph = await ok(await demo.therapist.get(path))
    assert_sound(graph)
    assert len(graph["evidence"]) == 7
    assert {n["status"] for n in graph["nodes"]} == {"confirmed"}
    assert [e for e in graph["edges"] if e["kind"] == "chronologically_precedes"]
    assert (await ok(await demo.therapist.get(f"{path}?topic=Travel")))["nodes"] == []
    last = max(graph["evidence"].values(), key=lambda e: e["occurred_at"])
    day = last["occurred_at"][:10]
    only = await ok(await demo.therapist.get(f"{path}?from={day}&to={day}"))
    assert {e["session_id"] for e in only["evidence"].values()} == {last["session_id"]}
    one = await ok(await demo.therapist.get(f"{path}?session_id={last['session_id']}"))
    assert one["evidence"].keys() == only["evidence"].keys() and len(one["evidence"]) == 3
    assert (await demo.therapist.get(f"{path}?from=soon")).status_code == 422


async def test_compare_is_chronological_and_holds_feelings_only(demo):
    found = await ok(await demo.therapist.get(f"/clients/{demo.client_id}/compare"))
    assert [i["value"] for e in found["entries"] for i in e["items"]] == [
        *("Worried", "Lonely", "Excluded", "Happy", "Worried", "Lonely")
    ]
    times = [e["occurred_at"] for e in found["entries"]]
    assert times == sorted(times)


# --- Summary ---


async def test_summary_cites_only_approved_lines(demo, provider):
    first, second = await ready(demo, provider, C1, "I stopped asking for the slides early.")
    path = f"/sessions/{demo.session_id}/summary"
    assert (await ok(await demo.therapist.get(path)))["items"] == []
    assert (await demo.client.act(first, "confirm")).status_code == 200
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


# --- Signed search queries ---


async def test_signed_query_lives_in_memory_only(demo, launch):
    path = f"/clients/{demo.client_id}/memory/query-captures"
    assert (await demo.client.post(path, {"consent_live_processing": False})).status_code == 422
    started = await ok(await demo.client.post(path, {"consent_live_processing": True}))
    assert started["mode"] == "fixture" and started["credentials"] is None
    one = f"{path}/{started['capture_id']}"
    async with asyncio.timeout(5):
        while (capture := await ok(await demo.client.get(one)))["state"] != "settled":
            await asyncio.sleep(0.01)
    assert capture["text"] == "When did I feel left out of meetings?"
    assert (await demo.therapist.get(one)).status_code == 404
    lines = await ok(await demo.client.get(f"/sessions/{demo.session_id}/transcript"))
    assert lines["transcripts"] == []
    assert not await db.pool().fetchval(
        "SELECT count(*) FROM utterances WHERE approved_text = $1", capture["text"]
    )
    assert (await demo.client.delete(one)).status_code == 204
    assert (await demo.client.get(one)).status_code == 404


async def test_query_without_a_provider_says_so(demo, monkeypatch):
    async def start(*_: Any) -> Any:
        raise ProviderError("provider_unavailable", "Live recognition is not available.")

    monkeypatch.setattr(providers, "start_query", start)
    path = f"/clients/{demo.client_id}/memory/query-captures"
    answer = await demo.client.post(path, {"consent_live_processing": True})
    assert answer.status_code == 503
    assert answer.json()["error"]["code"] == "provider_unavailable"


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

    async def ask(query: str) -> dict[str, Any]:
        body = {"query": query, "source": "typed", "confirmed": True}
        path = f"/clients/{demo.client_id}/memory/search"
        return await ok(await demo.therapist.post(path, body))

    found = await ask("excluded, materials, interpreter")
    assert found["ranking_mode"] == "hybrid_vector" and found["results"][0]["quote"] == EXCLUDED

    # Same size, other model: the stored vectors must be ignored, not compared.
    second = FakeEmbedder("model-b")
    monkeypatch.setattr(embedding, "get_embedder", lambda: second)
    row = await db.pool().fetchrow("SELECT * FROM utterances WHERE approved_text = $1"
                                   " AND client_id = $2", EXCLUDED, demo.client_id)  # fmt: skip
    found = await ask("excluded, materials, interpreter")
    assert found["results"][0]["quote"] == EXCLUDED
    async with db.pool().acquire() as conn:
        await index_quietly(conn, row["id"], row["revision"], row["approved_text"], row["topic"])
    models = await db.pool().fetch(
        "SELECT model FROM embeddings WHERE utterance_id = $1 ORDER BY model", row["id"]
    )
    assert [m["model"] for m in models] == ["model-a", "model-b"]

    # Same name, other size: ranking continues without the unusable vectors.
    monkeypatch.setattr(embedding, "get_embedder", lambda: FakeEmbedder("model-a", 8))
    assert (await ask("excluded"))["results"][0]["quote"] == EXCLUDED

    second.down = True
    monkeypatch.setattr(embedding, "get_embedder", lambda: second)
    assert (await ask("excluded"))["ranking_mode"] == "lexical"
