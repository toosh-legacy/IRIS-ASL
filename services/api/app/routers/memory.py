"""Therapist context (related, graph, compare, summary) and approved-memory search."""

import asyncio
from collections.abc import Iterable
from datetime import UTC, datetime, time, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from app.access import client_for, session_for
from app.config import get_settings
from app.db import pool
from app.errors import ApiException, not_found
from app.live import LiveSession, registry
from app.models.contracts import (
    Compare,
    DismissBody,
    Evidence,
    EvidenceList,
    Graph,
    MemorySearchBody,
    QueryCapture,
    QueryCaptureBody,
    QueryCaptureStart,
    Retrieval,
    Summary,
    SummaryItem,
    SummaryPatch,
    Threads,
    Transcript,
)
from app.pipeline import captures, summary
from app.pipeline.extract import client_feelings
from app.pipeline.graph import Observation, build_graph
from app.pipeline.retrieve import load_evidence, relate, retrieve
from app.pipeline.threads import thread
from app.providers import ProviderError
from app.security import AuthUser, CurrentUser, command_limit

router = APIRouter()
command = Depends(command_limit)
MAX_GRAPH_LINES = 12


# --- Current session ---


def _client_lines(live: LiveSession) -> list[Transcript]:
    return [
        t
        for t in live.ordered_transcripts()
        if t.speaker == "client" and t.state in ("settled", "corrected")
    ]


async def _related(conn: Any, live: LiveSession, line: Transcript, user_id: str) -> Retrieval:
    """What the sidebar already shows for this line, else a fresh local lookup."""
    if not live.memory_allowed:
        return Retrieval(for_utterance_id=line.utterance_id, source_revision=line.revision)
    shown = live.retrieval
    if (
        shown
        and shown.for_utterance_id == line.utterance_id
        and shown.source_revision == line.revision
    ):
        return shown
    context = live.contexts.get(line.utterance_id)
    found = await retrieve(
        conn,
        org_id=live.org_id,
        client_id=live.client.id,
        exclude_session_id=live.id,
        exclude_utterance_id=line.utterance_id,
        text=line.text,
        topic=context.topic if context else None,
        user_id=user_id,
        local_only=True,
    )
    return found.model_copy(update={"source_revision": line.revision})


@router.get("/sessions/{session_id}/related")
async def related(session_id: str, user: CurrentUser, utterance_id: str | None = None) -> Retrieval:
    await session_for(user, session_id, "therapist")
    live = await registry.open(session_id)
    lines = _client_lines(live)
    if utterance_id is not None:
        lines = [t for t in lines if t.utterance_id == utterance_id]
        if not lines:
            raise not_found()
    if not lines:
        return Retrieval()
    async with pool().acquire() as conn:
        return await _related(conn, live, lines[-1], user.id)


@router.post("/sessions/{session_id}/related/dismiss", status_code=204, dependencies=[command])
async def dismiss(session_id: str, body: DismissBody, user: CurrentUser) -> None:
    session = await session_for(user, session_id, "therapist")
    live = await registry.open(session_id)
    if body.from_utterance_id not in live.transcripts:
        raise not_found()
    async with pool().acquire() as conn, conn.transaction():
        found = await load_evidence(
            conn,
            org_id=session["org_id"],
            client_id=session["client_id"],
            ids=[body.to_utterance_id],
        )
        if not found or found[0].session_id == session_id:
            raise not_found()
        # Lock the record so a concurrent deletion cannot fail the foreign key.
        if not await conn.fetchval(
            "SELECT 1 FROM utterances WHERE id = $1 FOR KEY SHARE", body.to_utterance_id
        ):
            raise not_found()
        await conn.execute(
            "INSERT INTO dismissals"
            " (org_id, client_id, user_id, from_utterance_id, to_utterance_id)"
            " VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING",
            session["org_id"],
            session["client_id"],
            user.id,
            body.from_utterance_id,
            body.to_utterance_id,
        )
    # A dismissal concerns one pair, so results shown for another line keep the record.
    same = live.retrieval and live.retrieval.for_utterance_id == body.from_utterance_id
    live.drop_related([body.to_utterance_id] if same else [])


@router.get("/sessions/{session_id}/graph")
async def session_graph(session_id: str, user: CurrentUser) -> Graph:
    session = await session_for(user, session_id, "therapist")
    live = await registry.open(session_id)
    async with pool().acquire() as conn:
        lines = _client_lines(live)
        pairs = []
        for line in lines[-MAX_GRAPH_LINES:]:
            found = await _related(conn, live, line, user.id)
            pairs += [(line.utterance_id, r.utterance_id) for r in found.results]
        history = await load_evidence(
            conn,
            org_id=session["org_id"],
            client_id=session["client_id"],
            ids=list({past for _, past in pairs}),
        )
        sessions = {session_id, *(e.session_id for e in history)}
        observations = await _observations(conn, sessions)
    return build_graph([*_live_evidence(live, lines), *history], pairs, observations)


def _live_evidence(live: LiveSession, lines: Iterable[Transcript]) -> list[Evidence]:
    found = []
    for line in lines:
        context = live.contexts.get(line.utterance_id)
        found.append(
            Evidence(
                utterance_id=line.utterance_id,
                session_id=live.id,
                session_label=live.label,
                occurred_at=live.started_at + timedelta(milliseconds=line.t_start_ms),
                t_start_ms=line.t_start_ms,
                speaker=line.speaker,
                text=line.text,
                revision=line.revision,
                topic=context.topic if context else None,
                verification=line.verification,
                corrected=line.state == "corrected",
                items=context.items if context else [],
            )
        )
    return found


async def _observations(conn: Any, session_ids: Iterable[str]) -> list[Observation]:
    rows = await conn.fetch(
        "SELECT id, session_id, utterance_id, body, created_at FROM annotations"
        " WHERE session_id = ANY($1) AND kind = 'observation' AND status = 'active'"
        " ORDER BY created_at, id",
        list(session_ids),
    )
    return [Observation(**dict(r)) for r in rows]


# --- Approved history of one client ---


async def _history(user: AuthUser, client: Any) -> list[Evidence]:
    async with pool().acquire() as conn:
        return await load_evidence(
            conn,
            org_id=client["org_id"],
            client_id=client["id"],
            history=user.role == "therapist",
        )


def _moment(text: str | None, end: bool = False) -> datetime | None:
    if not text:
        return None
    try:
        moment = datetime.fromisoformat(text)
    except ValueError:
        raise ApiException(422, "invalid_request", "Dates must be ISO 8601.") from None
    if end and len(text) == 10:
        moment = datetime.combine(moment, time.max)
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


async def _dismissed(conn: Any, user: AuthUser, client: Any) -> set[tuple[str, str]]:
    rows = await conn.fetch(
        "SELECT from_utterance_id, to_utterance_id FROM dismissals"
        " WHERE user_id = $1 AND client_id = $2",
        user.id,
        client["id"],
    )
    return {(r["from_utterance_id"], r["to_utterance_id"]) for r in rows}


@router.get("/clients/{client_id}/threads")
async def threads(client_id: str, user: CurrentUser) -> Threads:
    client = await client_for(user, client_id, "therapist")
    own = [e for e in await _history(user, client) if e.speaker == "client"]
    async with pool().acquire() as conn:
        dismissed = await _dismissed(conn, user, client)
    return await asyncio.to_thread(thread, own, dismissed)


@router.get("/clients/{client_id}/graph")
async def client_graph(
    client_id: str,
    user: CurrentUser,
    topic: str | None = None,
    session_id: str | None = None,
    since: Annotated[str | None, Query(alias="from", max_length=40)] = None,
    until: Annotated[str | None, Query(alias="to", max_length=40)] = None,
) -> Graph:
    client = await client_for(user, client_id, "therapist")
    start, end = _moment(since), _moment(until, end=True)
    evidence = [
        e
        for e in await _history(user, client)
        if e.speaker == "client"
        and (not topic or e.topic == topic)
        and (not session_id or e.session_id == session_id)
        and (start is None or e.occurred_at >= start)
        and (end is None or e.occurred_at <= end)
    ]
    async with pool().acquire() as conn:
        observations = await _observations(conn, {e.session_id for e in evidence})
        dismissed = await _dismissed(conn, user, client)
    pairs = await asyncio.to_thread(relate, evidence, dismissed)
    return build_graph(evidence, pairs, observations)


@router.get("/clients/{client_id}/evidence")
async def evidence(client_id: str, user: CurrentUser) -> EvidenceList:
    client = await client_for(user, client_id)
    found = await _history(user, client)
    if user.role == "client":
        found = [
            e.model_copy(update={"items": [], "topic": None})
            for e in found
            if e.speaker == "client"
        ]
    return EvidenceList(evidence=found)


@router.get("/clients/{client_id}/compare")
async def compare(client_id: str, user: CurrentUser, topic: str | None = None) -> Compare:
    client = await client_for(user, client_id, "therapist")
    entries = [
        e.model_copy(update={"items": client_feelings(e.items)})
        for e in await _history(user, client)
        if e.speaker == "client" and (not topic or e.topic == topic)
    ]
    return Compare(topic=topic or None, entries=[e for e in entries if e.items])


@router.post("/clients/{client_id}/memory/search", dependencies=[command])
async def search(client_id: str, body: MemorySearchBody, user: CurrentUser) -> Retrieval:
    client = await client_for(user, client_id)
    if not body.confirmed:
        raise ApiException(422, "query_not_confirmed", "Confirm the search words first.")
    async with pool().acquire() as conn:
        # No topic: a search answers the words that were asked, not the subject around them.
        found = await retrieve(
            conn,
            org_id=client["org_id"],
            client_id=client["id"],
            exclude_session_id=None,
            exclude_utterance_id=None,
            text=body.query,
            topic=None,
            user_id=user.id,
            limit=5,
        )
    if user.role == "client":
        plain: dict[str, Any] = {
            "topic": None,
            "feelings": [],
            "matched_terms": [],
            "contrast": False,
            "reason": "Matches your search.",
        }
        found.results = [r.model_copy(update=plain) for r in found.results]
    return found


# --- Signed search queries ---


def _capture(capture_id: str, user: AuthUser, client_id: str) -> captures.Capture:
    capture = captures.get(capture_id, user.id, client_id)
    if capture is None:
        raise not_found()
    return capture


@router.post("/clients/{client_id}/memory/query-captures", dependencies=[command])
async def start_capture(
    client_id: str, body: QueryCaptureBody, user: CurrentUser
) -> QueryCaptureStart:
    await client_for(user, client_id)
    try:
        capture, credentials = await captures.start(user.id, client_id)
    except ProviderError as exc:
        raise ApiException(503, exc.code, exc.message) from None
    return QueryCaptureStart(
        capture_id=capture.id, mode=get_settings().app_mode, credentials=credentials
    )


@router.get("/clients/{client_id}/memory/query-captures/{capture_id}")
async def read_capture(client_id: str, capture_id: str, user: CurrentUser) -> QueryCapture:
    await client_for(user, client_id)
    return _capture(capture_id, user, client_id).view()


@router.delete(
    "/clients/{client_id}/memory/query-captures/{capture_id}",
    status_code=204,
    dependencies=[command],
)
async def delete_capture(client_id: str, capture_id: str, user: CurrentUser) -> None:
    await client_for(user, client_id)
    captures.discard(_capture(capture_id, user, client_id))


# --- Summary ---


async def _approved(conn: Any, session: Any) -> dict[str, Evidence]:
    found = await load_evidence(
        conn,
        org_id=session["org_id"],
        client_id=session["client_id"],
        session_id=session["id"],
        history=False,
    )
    return {e.utterance_id: e for e in found}


async def _lock(conn: Any, session_id: str) -> None:
    """Purges take the same lock, so a withdrawn line cannot return through a summary."""
    if not await conn.fetchval("SELECT 1 FROM sessions WHERE id = $1 FOR UPDATE", session_id):
        raise not_found()


def _summary(row: Any, items: list[SummaryItem]) -> Summary:
    return Summary(
        session_id=row["session_id"],
        items=items,
        status=row["status"],
        revision=row["revision"],
        updated_at=row["updated_at"],
    )


def _dump(items: Iterable[SummaryItem]) -> list[dict[str, Any]]:
    return [i.model_dump() for i in items]


@router.get("/sessions/{session_id}/summary")
async def read_summary(session_id: str, user: CurrentUser) -> Summary:
    session = await session_for(user, session_id, "therapist")
    async with pool().acquire() as conn, conn.transaction():
        await _lock(conn, session_id)
        approved = await _approved(conn, session)
        row = await conn.fetchrow("SELECT * FROM summaries WHERE session_id = $1", session_id)
        items = [SummaryItem(**i) for i in row["items"]] if row else []
        if row is None or summary.is_untouched(items, row["status"]):
            fresh = summary.draft(list(approved.values()))
            if row is None or fresh != items:
                row = await conn.fetchrow(
                    "INSERT INTO summaries (session_id, items, status) VALUES ($1, $2, 'draft')"
                    " ON CONFLICT (session_id) DO UPDATE SET items = excluded.items,"
                    " revision = summaries.revision + 1, updated_at = now() RETURNING *",
                    session_id,
                    _dump(fresh),
                )
            items = fresh
    return _summary(row, summary.supported(items, approved))


@router.patch("/sessions/{session_id}/summary", dependencies=[command])
async def save_summary(session_id: str, body: SummaryPatch, user: CurrentUser) -> Summary:
    session = await session_for(user, session_id, "therapist")
    async with pool().acquire() as conn, conn.transaction():
        await _lock(conn, session_id)
        revision = await conn.fetchval(
            "SELECT revision FROM summaries WHERE session_id = $1", session_id
        )
        if revision != body.expected_revision:
            raise ApiException(409, "stale_revision", "The summary changed. Reload it first.")
        items = summary.to_save(body.items, await _approved(conn, session))
        row = await conn.fetchrow(
            "UPDATE summaries SET items = $2, status = $3, revision = revision + 1,"
            " approved_by = $4, updated_at = now() WHERE session_id = $1 RETURNING *",
            session_id,
            _dump(items),
            body.status,
            user.id if body.status == "approved" else None,
        )
    return _summary(row, items)
