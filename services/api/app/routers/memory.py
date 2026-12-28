"""What the therapist sees of earlier lines (threads, evidence, dismissals), and the summary."""

import asyncio
from collections.abc import Iterable
from typing import Any

from fastapi import APIRouter, Depends

from app.access import client_for, session_for
from app.db import pool
from app.errors import ApiException, not_found
from app.live import registry
from app.models.contracts import (
    DismissBody,
    Evidence,
    EvidenceList,
    Summary,
    SummaryItem,
    SummaryPatch,
    Threads,
)
from app.pipeline import summary
from app.pipeline.retrieve import load_evidence
from app.pipeline.threads import thread
from app.security import AuthUser, CurrentUser, command_limit

router = APIRouter()
command = Depends(command_limit)


# --- Current session ---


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


# --- Approved history of one client ---


async def _history(user: AuthUser, client: Any) -> list[Evidence]:
    async with pool().acquire() as conn:
        return await load_evidence(
            conn,
            org_id=client["org_id"],
            client_id=client["id"],
            history=user.role == "therapist",
        )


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
