"""What is allowed to stay. Every function here is one transaction on the caller's connection.

All of them lock the session row first, so saving, purging and summary edits cannot interleave.
"""

from collections.abc import Iterable, Mapping
from datetime import timedelta
from typing import Any

from app.errors import ApiException, log_exception, not_found
from app.models.contracts import (
    SCOPES,
    ConsentState,
    Role,
    Scope,
    Transcript,
    UtteranceContext,
)
from app.pipeline.retrieve import index_utterance
from app.security import AuthUser


async def load_consent(conn: Any, session_id: str, user_id: str, role: Role) -> ConsentState:
    rows = await conn.fetch(
        "SELECT DISTINCT ON (scope) scope, granted, version FROM consents"
        " WHERE session_id = $1 AND participant_id = $2 ORDER BY scope, version DESC",
        session_id,
        user_id,
    )
    granted = {r["scope"]: r["granted"] for r in rows}
    return ConsentState(
        participant_id=user_id,
        role=role,
        scopes={scope: granted.get(scope, False) for scope in SCOPES},
        version=max((r["version"] for r in rows), default=0),
    )


async def audit(conn: Any, org_id: str, actor_id: str | None, action: str, object_id: str) -> None:
    """Non-content trail: ids and action names only."""
    await conn.execute(
        "INSERT INTO audit_events (org_id, actor_id, action, object_id) VALUES ($1, $2, $3, $4)",
        org_id,
        actor_id,
        action,
        object_id,
    )


async def index_quietly(
    conn: Any, utterance_id: str, revision: int, text: str, topic: str | None
) -> None:
    """A missing vector only means lexical ranking for that row, so never fail the save."""
    try:
        async with conn.transaction():
            await index_utterance(conn, utterance_id, revision, text, topic)
    except Exception as exc:
        log_exception("index", exc)


async def _lock_session(conn: Any, session_id: str) -> Any:
    row = await conn.fetchrow("SELECT * FROM sessions WHERE id = $1 FOR UPDATE", session_id)
    if row is None:
        raise not_found()
    return row


async def persist_line(
    conn: Any,
    line: Transcript,
    context: UtteranceContext | None,
    speaker_id: str,
    index: bool = True,
) -> bool:
    """Save a settled line, or replace an older revision of it.

    Returns False when the speaker has not allowed saving.
    """
    async with conn.transaction():
        session = await _lock_session(conn, line.session_id)
        consent = await load_consent(conn, line.session_id, speaker_id, line.speaker)
        if not consent.scopes["transcript_persistence"]:
            return False
        stored = await conn.fetchval(
            "SELECT revision FROM utterances WHERE id = $1 AND session_id = $2",
            line.utterance_id,
            line.session_id,
        )
        if stored == line.revision:
            return True
        if stored is not None and stored > line.revision:
            raise ApiException(409, "stale_revision", "This line changed. Reload it and try again.")
        topic = context.topic if context else None
        if stored is not None:
            # The composite foreign keys pin derived rows to a revision, so they go first.
            await conn.execute(
                "DELETE FROM context_items WHERE utterance_id = $1", line.utterance_id
            )
            await conn.execute("DELETE FROM embeddings WHERE utterance_id = $1", line.utterance_id)
            await conn.execute(
                "UPDATE utterances SET revision = $2, approved_text = $3, topic = $4,"
                " corrected = $5 WHERE id = $1",
                line.utterance_id,
                line.revision,
                line.text,
                topic,
                line.state == "corrected",
            )
            await _withdraw_citations(conn, line.session_id, [line.utterance_id], purge=False)
        else:
            await conn.execute(
                "INSERT INTO utterances (id, org_id, client_id, session_id, speaker_id, speaker,"
                " source, source_language, t_start_ms, t_end_ms, occurred_at, revision,"
                " approved_text, topic, corrected, unsure)"
                " VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)",
                line.utterance_id,
                session["org_id"],
                session["client_id"],
                line.session_id,
                speaker_id,
                line.speaker,
                line.provider,
                line.source_language,
                line.t_start_ms,
                line.t_end_ms,
                session["started_at"] + timedelta(milliseconds=line.t_start_ms),
                line.revision,
                line.text,
                topic,
                line.state == "corrected",
                line.unsure,
            )
        for item in context.items if context else []:
            await conn.execute(
                "INSERT INTO context_items (id, utterance_id, source_revision, kind, value,"
                " subject, time_context, source_span, origin, verification)"
                " VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'confirmed')",
                item.id,
                line.utterance_id,
                line.revision,
                item.kind,
                item.value,
                item.subject,
                item.time_context,
                item.source_span,
                item.origin,
            )
        if index:
            await index_quietly(conn, line.utterance_id, line.revision, line.text, topic)
        action = "utterance.saved" if stored is None else "utterance.corrected"
        await audit(conn, session["org_id"], speaker_id, action, line.utterance_id)
    return True


async def purge_utterance(
    conn: Any, session_id: str, utterance_id: str, actor_id: str, action: str = "utterance.purged"
) -> None:
    """Remove a line and everything derived from it. Also valid for lines never saved,
    because notes and summaries may already refer to them."""
    async with conn.transaction():
        session = await _lock_session(conn, session_id)
        await _purge(conn, session_id, [utterance_id])
        await audit(conn, session["org_id"], actor_id, action, utterance_id)


async def _purge(conn: Any, session_id: str, ids: list[str]) -> None:
    await conn.execute(
        "DELETE FROM utterances WHERE id = ANY($1) AND session_id = $2", ids, session_id
    )
    await conn.execute("DELETE FROM dismissals WHERE from_utterance_id = ANY($1)", ids)
    await _withdraw_citations(conn, session_id, ids, purge=True)


async def _withdraw_citations(
    conn: Any, session_id: str, ids: Iterable[str], *, purge: bool
) -> None:
    gone = set(ids)
    # A correction only flags the note: the therapist's own words are not the speaker's to erase.
    await conn.execute(
        "UPDATE annotations SET status = 'source_withdrawn', updated_at = now(),"
        " body = CASE WHEN $3 THEN '' ELSE body END"
        " WHERE session_id = $1 AND utterance_id = ANY($2)",
        session_id,
        list(gone),
        purge,
    )
    items = await conn.fetchval("SELECT items FROM summaries WHERE session_id = $1", session_id)
    kept = [i for i in items or [] if not gone & set(i["source_utterance_ids"])]
    if items is not None and len(kept) != len(items):
        await conn.execute(
            "UPDATE summaries SET items = $2, status = 'draft', approved_by = NULL,"
            " revision = revision + 1, updated_at = now() WHERE session_id = $1",
            session_id,
            kept,
        )


async def apply_consent_change(
    conn: Any, session_id: str, user: AuthUser, changes: Mapping[Scope, bool]
) -> tuple[ConsentState, list[str]]:
    """Record changed scopes. Returns the new state and the ids of any lines purged by it."""
    async with conn.transaction():
        session = await _lock_session(conn, session_id)
        before = await load_consent(conn, session_id, user.id, user.role)
        changed = {s: g for s, g in changes.items() if before.scopes[s] != g}
        if not changed:
            return before, []
        version = before.version + 1
        for scope, granted in changed.items():
            await conn.execute(
                "INSERT INTO consents (session_id, participant_id, scope, granted, version)"
                " VALUES ($1, $2, $3, $4, $5)",
                session_id,
                user.id,
                scope,
                granted,
                version,
            )
            action = f"consent.{scope}.{'granted' if granted else 'revoked'}"
            await audit(conn, session["org_id"], user.id, action, session_id)
        purged: list[str] = []
        if changed.get("transcript_persistence") is False:
            rows = await conn.fetch(
                "SELECT id FROM utterances WHERE session_id = $1 AND speaker_id = $2",
                session_id,
                user.id,
            )
            purged = [r["id"] for r in rows]
            await _purge(conn, session_id, purged)
        after = before.model_copy(
            update={"scopes": {**before.scopes, **changed}, "version": version}
        )
        return after, purged
