"""Approved history: scoped in SQL first, ranked in memory second."""

import asyncio
import logging
import math
from collections.abc import Sequence
from dataclasses import dataclass, field, replace
from datetime import datetime
from typing import Any

from app.models.contracts import (
    ContextItem,
    Evidence,
    RelatedFeeling,
    RelatedRecord,
    Retrieval,
)
from app.pipeline.extract import client_feelings
from app.pipeline.feelings import find_feelings
from app.pipeline.lexicon import DIRECTION, PEOPLE, concepts, words
from app.providers import embedding, meaning

log = logging.getLogger(__name__)

TOPIC_WEIGHT = 0.4
THRESHOLD = 0.35  # one shared idea in a short query, or the same topic; tune with tests/eval
RELATIVE_CUTOFF = 0.6  # drop results far weaker than the best one
VECTOR_WEIGHT = 0.6
VECTOR_FLOOR = 0.3  # cosine below this says nothing about relatedness
PERSON_WEIGHT = 0.3  # "my manager" alone does not make two lines about the same matter
UNSEEN_WEIGHT = 2.5  # a query idea no record has; fixed, so a long history does not inflate it
# With the local model, closeness in meaning leads and the two signals above only help it.
# Chosen on tune.json and locked.json; tests/eval/fresh.json was kept back to check the result.
WORD_BONUS = 0.1
SEARCH_WORD_BONUS = 0.5  # somebody who types a word wants the lines that have it
TOPIC_BONUS = 0.2
CLOSE = 0.52
CLOSE_ON_TOPIC = 0.36  # the topic already says they belong together
MAX_COMPARED = 400  # newest lines the model reads; older ones still match by their words
MAX_DIMS = 16_000  # the most a pgvector column value can hold
MAX_ROWS = 5000
MAX_RELATED_LINES = 100  # the pairwise pass is quadratic

# A line is usable only while its speaker allows saving and, for history, while the client of
# that session allows memory. The newest version of a scope is its current state.
_GRANTED = """
    coalesce((SELECT k.granted FROM consents k
              WHERE k.session_id = u.session_id AND k.participant_id = {who}
                AND k.scope = '{scope}'
              ORDER BY k.version DESC LIMIT 1), false)"""
_SAVED = _GRANTED.format(who="u.speaker_id", scope="transcript_persistence")
_MEMORY = _GRANTED.format(who="c.user_id", scope="memory_retrieval")
_FROM = """
    FROM utterances u
    JOIN sessions s ON s.id = u.session_id AND s.client_id = u.client_id AND s.org_id = u.org_id
    JOIN clients c ON c.id = u.client_id AND c.org_id = u.org_id
    WHERE u.org_id = $1 AND u.client_id = $2 AND u.verification = 'confirmed'
"""
_COLUMNS = """
    u.id, u.session_id, s.label, u.occurred_at, u.t_start_ms, u.speaker, u.approved_text,
    u.revision, u.topic, u.corrected
"""


async def load_evidence(
    conn: Any,
    *,
    org_id: str,
    client_id: str,
    session_id: str | None = None,
    ids: Sequence[str] | None = None,
    history: bool = True,
) -> list[Evidence]:
    """Approved lines, oldest first. `history=False` is for a session looking at itself, or a
    client looking at their own words, where the memory scope does not apply."""
    rows = await conn.fetch(
        f"SELECT {_COLUMNS} {_FROM} AND {_SAVED} AND ($3::text IS NULL OR u.session_id = $3)"  # noqa: S608
        f" AND ($4::text[] IS NULL OR u.id = ANY($4)) AND (NOT $5 OR {_MEMORY})"
        f" ORDER BY u.occurred_at DESC, u.id LIMIT {MAX_ROWS}",
        org_id,
        client_id,
        session_id,
        list(ids) if ids is not None else None,
        history,
    )
    items = await _items(conn, [r["id"] for r in rows])
    return [
        Evidence(
            utterance_id=r["id"],
            session_id=r["session_id"],
            session_label=r["label"],
            occurred_at=r["occurred_at"],
            t_start_ms=r["t_start_ms"],
            speaker=r["speaker"],
            text=r["approved_text"],
            revision=r["revision"],
            topic=r["topic"],
            verification="confirmed",
            corrected=r["corrected"],
            items=items.get(r["id"], []),
        )
        for r in reversed(rows)
    ]


async def _items(conn: Any, ids: list[str]) -> dict[str, list[ContextItem]]:
    rows = await conn.fetch(
        "SELECT i.* FROM context_items i"
        " JOIN utterances u ON u.id = i.utterance_id AND u.revision = i.source_revision"
        " WHERE i.utterance_id = ANY($1) AND i.verification = 'confirmed' ORDER BY i.id",
        ids,
    )
    found: dict[str, list[ContextItem]] = {}
    for row in rows:
        item = ContextItem(**{name: row[name] for name in ContextItem.model_fields})
        found.setdefault(row["utterance_id"], []).append(item)
    return found


@dataclass(frozen=True)
class Record:
    id: str
    text: str
    topic: str | None
    occurred_at: datetime
    similarity: float | None = None
    closeness: float | None = None  # from the local model


@dataclass
class Match:
    record: Record
    score: float
    terms: list[str] = field(default_factory=list)  # the record's own words
    same_topic: bool = False


def rank(
    text: str, topic: str | None, records: Sequence[Record], search: bool = False
) -> list[Match]:
    if not records:
        return []
    query = concepts(text)
    owned = [concepts(r.text) for r in records]
    # Ideas that few records share say more about a match than ones they all share.
    weight = {}
    for k, word in query.items():
        holders = sum(k in own for own in owned)
        weight[k] = 1 + math.log((len(records) + 1) / (1 + holders)) if holders else UNSEEN_WEIGHT
        if word in PEOPLE:
            weight[k] *= PERSON_WEIGHT
    total = sum(weight.values()) or 1
    matches: list[Match] = []
    seen = {" ".join(words(text))}
    for record in sorted(records, key=lambda r: r.occurred_at, reverse=True):
        normalized = " ".join(words(record.text))
        if normalized in seen:
            continue
        seen.add(normalized)
        own = concepts(record.text)
        shared = query.keys() & own.keys()
        same_topic = topic is not None and topic == record.topic
        overlap = sum(weight[k] for k in shared) / total
        if record.closeness is not None:
            bonus = SEARCH_WORD_BONUS if search else WORD_BONUS
            score = record.closeness + bonus * overlap + TOPIC_BONUS * same_topic
            # A short search is often a single word, which says little about meaning.
            bar = CLOSE_ON_TOPIC if same_topic else CLOSE
            if score >= bar or (topic is None and overlap >= THRESHOLD):
                matches.append(Match(record, score, sorted(own[k] for k in shared), same_topic))
            continue
        score = overlap + TOPIC_WEIGHT * same_topic
        if record.similarity is not None:
            above = max(0.0, record.similarity - VECTOR_FLOOR) / (1 - VECTOR_FLOOR)
            score += VECTOR_WEIGHT * above
        if score >= THRESHOLD:
            matches.append(Match(record, score, sorted(own[k] for k in shared), same_topic))
    # The sort is stable, so among equals the newest stays first.
    matches.sort(key=lambda m: -round(m.score, 3))
    # Somebody who searches for a feeling wants every line that states it, however weak the rest.
    return [
        m
        for m in matches
        if m.score >= RELATIVE_CUTOFF * matches[0].score
        or (search and any(term in DIRECTION for term in m.terms))
    ]


async def with_closeness(text: str, records: Sequence[Record]) -> list[Record]:
    """The records, newest first, with how close each is in meaning when the model is there."""
    newest = sorted(records, key=lambda r: r.occurred_at, reverse=True)
    close = await meaning.compare(text, [r.text for r in newest[:MAX_COMPARED]])
    if close is None:
        return newest
    # Beyond the limit a line is judged by its words alone, on the same scale.
    known = [*close, *[0.0] * (len(newest) - len(close))]
    return [replace(r, closeness=c) for r, c in zip(newest, known, strict=True)]


def relate(evidence: Sequence[Evidence], dismissed: set[tuple[str, str]]) -> list[tuple[str, str]]:
    """(later line, earlier line) pairs across sessions, ranked the way retrieval ranks them.

    Runs the model, so call it from a thread.
    """
    recent = list(evidence)[-MAX_RELATED_LINES:]
    found = meaning.vectors([e.text for e in recent])
    near = None if found is None else (found @ found.T).tolist()
    pairs = []
    for i, line in enumerate(recent):
        earlier = [
            Record(
                e.utterance_id,
                e.text,
                e.topic,
                e.occurred_at,
                closeness=near[i][j] if near else None,
            )
            for j, e in enumerate(recent)
            if e.occurred_at < line.occurred_at
            and e.session_id != line.session_id
            and (line.utterance_id, e.utterance_id) not in dismissed
        ]
        pairs += [
            (line.utterance_id, m.record.id) for m in rank(line.text, line.topic, earlier)[:3]
        ]
    return pairs


def _directions(labels: Sequence[str]) -> set[int]:
    return {d for d in (DIRECTION.get(label.lower(), 0) for label in labels) if d}


def _reason(match: Match, contrast: bool, feelings: list[RelatedFeeling]) -> str:
    parts = []
    if match.same_topic:
        parts.append(f"Same topic: {match.record.topic}.")
    if match.terms:
        parts.append(f"Shared wording: {', '.join(match.terms)}.")
    if not parts:
        parts.append("Close in meaning.")
    if contrast:
        named = ", ".join(dict.fromkeys(f.value.lower() for f in feelings))
        parts.append(f"A different feeling was reported in this line: {named}.")
    return " ".join(parts)


async def retrieve(
    conn: Any,
    *,
    org_id: str,
    client_id: str,
    exclude_session_id: str | None,
    exclude_utterance_id: str | None,
    text: str,
    topic: str | None,
    user_id: str,
    limit: int = 3,
    local_only: bool = False,
) -> Retrieval:
    """`user_id` is the viewer: only their own dismissals apply. The caller checks membership."""
    vector = None if local_only else await _embed(text, topic)
    model, values = vector or (None, None)
    rows = await conn.fetch(
        f"""
        SELECT {_COLUMNS},
               -- CASE keeps vectors of another size away from the operator, which would fail.
               (SELECT CASE WHEN e.dims = $7 THEN 1 - (e.vector <=> $8::text::vector) END
                FROM embeddings e
                WHERE e.utterance_id = u.id AND e.revision = u.revision AND e.model = $6
               ) AS similarity
        {_FROM}
          AND u.speaker = 'client' AND {_SAVED} AND {_MEMORY}
          AND ($3::text IS NULL OR u.session_id <> $3)
          AND ($4::text IS NULL OR u.id <> $4)
          AND NOT EXISTS (SELECT 1 FROM dismissals d
                          WHERE d.user_id = $5 AND d.from_utterance_id = $4
                            AND d.to_utterance_id = u.id)
        ORDER BY u.occurred_at DESC LIMIT {MAX_ROWS}
        """,  # noqa: S608
        org_id,
        client_id,
        exclude_session_id,
        exclude_utterance_id,
        user_id,
        model,
        len(values) if values else None,
        _literal(values) if values else None,
    )
    by_id = {r["id"]: r for r in rows}
    records = [
        Record(r["id"], r["approved_text"], r["topic"], r["occurred_at"], r["similarity"])
        for r in rows
    ]
    records = await with_closeness(text, records)
    close = any(r.closeness is not None for r in records)
    matches = rank(text, topic, records, search=exclude_utterance_id is None)[:limit]
    items = await _items(conn, [m.record.id for m in matches])
    current = _directions(
        [f.label for f in find_feelings(text) if f.verdict == "client" and f.time != "hypothetical"]
    )
    results = []
    for match in matches:
        row = by_id[match.record.id]
        feelings = [
            RelatedFeeling(value=i.value, time_context=i.time_context, source_span=i.source_span)
            for i in client_feelings(items.get(row["id"], []))
        ]
        then = _directions([f.value for f in feelings])
        contrast = bool(current and then and not current & then)
        results.append(
            RelatedRecord(
                utterance_id=row["id"],
                session_id=row["session_id"],
                session_label=row["label"],
                occurred_at=row["occurred_at"],
                t_start_ms=row["t_start_ms"],
                quote=row["approved_text"],
                topic=row["topic"],
                reason=_reason(match, contrast, feelings),
                matched_terms=match.terms,
                contrast=contrast,
                feelings=feelings,
            )
        )
    return Retrieval(
        for_utterance_id=exclude_utterance_id,
        ranking_mode="hybrid_vector" if vector or close else "lexical",
        results=results,
    )


async def index_utterance(
    conn: Any, utterance_id: str, revision: int, text: str, topic: str | None
) -> None:
    vector = await _embed(text, topic)
    if vector is None:
        return
    model, values = vector
    await conn.execute(
        """
        INSERT INTO embeddings (utterance_id, revision, model, dims, vector)
        VALUES ($1, $2, $3, $4, $5::text::vector)
        ON CONFLICT (utterance_id, model) DO UPDATE
          SET revision = excluded.revision, dims = excluded.dims, vector = excluded.vector
        """,
        utterance_id,
        revision,
        model,
        len(values),
        _literal(values),
    )


async def _embed(text: str, topic: str | None) -> tuple[str, list[float]] | None:
    embedder = embedding.get_embedder()
    if embedder is None:
        return None
    try:
        async with asyncio.timeout(embedding.TIMEOUT_S):
            values = await embedder.embed(f"{topic}: {text}" if topic else text)
        # Beyond single precision, or without a direction, the database cannot compare it.
        usable = len(values) <= MAX_DIMS and 1e-18 < math.hypot(*values) < 1e18
    except embedding.EmbeddingUnavailable:
        return None
    except Exception as exc:  # a broken server must not take search down with it
        log.warning("embedding unusable: %s", type(exc).__name__)
        return None
    return (embedder.model, values) if usable else None


def _literal(values: Sequence[float]) -> str:
    return f"[{','.join(map(repr, values))}]"
