import base64
import binascii
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.access import client_for, session_for
from app.config import get_settings
from app.db import pool
from app.errors import ApiException
from app.live import registry
from app.models.contracts import (
    JoinResult,
    SessionCreateBody,
    SessionPage,
    SessionState,
    SessionSummary,
    TranscriptList,
)
from app.security import CurrentUser, command_limit
from app.services.retention import audit
from app.services.seed import add_meeting, add_session

CAPABILITIES = {
    "therapist": ["speak", "clarify", "context", "graph", "annotate", "summarize", "end"],
    "client": ["sign", "confirm", "correct", "retract", "delete"],
}

router = APIRouter()
command = Depends(command_limit)


@router.post("/sessions", dependencies=[command])
async def create_session(body: SessionCreateBody, user: CurrentUser) -> SessionState:
    client = await client_for(user, body.client_id, "therapist")
    members = {user.id: "therapist"}
    if client["user_id"]:
        members[client["user_id"]] = "client"
    async with pool().acquire() as conn, conn.transaction():
        count = await conn.fetchval(
            "SELECT count(*) FROM sessions WHERE client_id = $1 AND org_id = $2",
            client["id"],
            user.org_id,
        )
        session_id = await add_session(
            conn,
            user.org_id,
            client["id"],
            members,
            body.label or f"Session {count + 1}",
            get_settings().app_mode,
        )
        await add_meeting(conn, session_id=session_id, therapist_id=user.id)
        await audit(conn, user.org_id, user.id, "session.created", session_id)
    return (await registry.open(session_id)).view()


@router.get("/sessions/{session_id}")
async def get_session(session_id: str, user: CurrentUser) -> SessionState:
    await session_for(user, session_id)
    return (await registry.open(session_id)).view()


@router.post("/sessions/{session_id}/join", dependencies=[command])
async def join_session(session_id: str, user: CurrentUser) -> JoinResult:
    await session_for(user, session_id)
    live = await registry.open(session_id)
    return JoinResult(session=live.view(), capabilities=CAPABILITIES[user.role])


@router.post("/sessions/{session_id}/end", dependencies=[command])
async def end_session(session_id: str, user: CurrentUser) -> SessionState:
    await session_for(user, session_id, "therapist")
    live = await registry.open(session_id)
    if live.state == "open":
        await live.end()
    # Not only when it was open in memory: an earlier attempt may have failed to record it.
    async with pool().acquire() as conn, conn.transaction():
        ended = await conn.fetchval(
            "UPDATE sessions SET state = 'ended', ended_at = now()"
            " WHERE id = $1 AND org_id = $2 AND state = 'open' RETURNING id",
            session_id,
            user.org_id,
        )
        if ended:
            await audit(conn, user.org_id, user.id, "session.ended", session_id)
    return live.view()


@router.get("/sessions/{session_id}/transcript")
async def transcript(session_id: str, user: CurrentUser) -> TranscriptList:
    await session_for(user, session_id)
    return TranscriptList(transcripts=(await registry.open(session_id)).ordered_transcripts())


def _encode_cursor(started_at: datetime, session_id: str) -> str:
    return base64.urlsafe_b64encode(f"{started_at.isoformat()}|{session_id}".encode()).decode()


def _decode_cursor(cursor: str) -> tuple[datetime, str]:
    try:
        moment, _, session_id = base64.urlsafe_b64decode(cursor).decode().partition("|")
        parsed = datetime.fromisoformat(moment)
        if parsed.tzinfo is None or "\0" in session_id:
            raise ValueError
        # The database needs UTC, and the first and last days may not exist there.
        return parsed.astimezone(UTC), session_id
    except (ValueError, OverflowError, binascii.Error):
        raise ApiException(422, "invalid_cursor", "That page is not available.") from None


@router.get("/clients/{client_id}/sessions")
async def client_sessions(
    client_id: str,
    user: CurrentUser,
    cursor: Annotated[str | None, Query(max_length=400)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> SessionPage:
    client = await client_for(user, client_id)
    before = _decode_cursor(cursor) if cursor else (None, None)
    # A therapist sees derived topics and feelings only while the client allows memory retrieval.
    # The client never sees feelings or that notes exist.
    rows = await pool().fetch(
        """
        SELECT s.id, s.label, s.state, s.mode, s.started_at, s.ended_at,
          ARRAY(SELECT DISTINCT t.topic FROM utterances t
                WHERE t.session_id = s.id AND t.topic IS NOT NULL AND v.visible ORDER BY 1) topics,
          ARRAY(SELECT DISTINCT i.value FROM context_items i
                JOIN utterances t ON t.id = i.utterance_id
                WHERE t.session_id = s.id AND i.kind = 'reported_feeling'
                  AND i.subject = 'client' AND v.visible AND $4 = 'therapist'
                ORDER BY 1) feelings,
          (SELECT count(*) FROM utterances t WHERE t.session_id = s.id AND v.visible)
            AS approved_count,
          (SELECT count(*) FROM annotations a WHERE a.session_id = s.id AND $4 = 'therapist')
            AS note_count,
          v.memory_allowed
        FROM sessions s
        CROSS JOIN LATERAL (
          SELECT $4 = 'client' OR coalesce((
            SELECT granted FROM consents k
            WHERE k.session_id = s.id AND k.participant_id = $3 AND k.scope = 'memory_retrieval'
            ORDER BY version DESC LIMIT 1), false) AS visible,
            coalesce((
            SELECT granted FROM consents k
            WHERE k.session_id = s.id AND k.participant_id = $3 AND k.scope = 'memory_retrieval'
            ORDER BY version DESC LIMIT 1), false) AS memory_allowed) v
        WHERE s.org_id = $1 AND s.client_id = $2
          AND ($5::timestamptz IS NULL OR (s.started_at, s.id) < ($5, $6))
        ORDER BY s.started_at DESC, s.id DESC LIMIT $7
        """,
        user.org_id,
        client["id"],
        client["user_id"],
        user.role,
        *before,
        limit + 1,
    )
    page = rows[:limit]
    more = len(rows) > limit
    return SessionPage(
        sessions=[SessionSummary(**dict(r)) for r in page],
        next_cursor=_encode_cursor(page[-1]["started_at"], page[-1]["id"]) if more else None,
    )
