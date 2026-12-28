"""The portal: calendar, records a therapist may publish, check-ins and the history assistant.

A patient sees their own meetings and published records only. Nothing here tells them that an
unpublished record exists.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends

from app.access import client_for, require_role, session_for
from app.config import get_settings
from app.db import pool
from app.errors import ApiException, not_found
from app.models.contracts import (
    AskAnswer,
    AskBody,
    CheckinBody,
    ClientRef,
    Meeting,
    MeetingBody,
    MeetingJoin,
    MeetingList,
    PatientRecord,
    RecordBody,
    RecordList,
    RecordPatch,
)
from app.pipeline.lexicon import topic_of
from app.security import AuthUser, CurrentUser, command_limit, new_id
from app.services.assistant import answer
from app.services.retention import audit
from app.services.seed import add_session

EARLY = timedelta(minutes=15)  # the door opens this long before the start
LATE = timedelta(hours=2)  # and closes this long after the planned end
MAX_MEETINGS = 500
MAX_RECORDS = 500

router = APIRouter()
command = Depends(command_limit)

# $1 org, $2 user, $3 role: the same scope rules as app/access.py.
_MEETINGS = """
    SELECT m.*, c.display_name AS client_name, t.display_name AS therapist_name,
           s.state AS session_state
    FROM meetings m
    JOIN clients c ON c.id = m.client_id AND c.org_id = m.org_id
    JOIN users t ON t.id = m.therapist_id
    LEFT JOIN sessions s ON s.id = m.session_id
    WHERE m.org_id = $1 AND CASE WHEN $3 = 'client' THEN c.user_id = $2
      ELSE m.therapist_id = $2 AND EXISTS (
        SELECT 1 FROM client_access a WHERE a.client_id = c.id AND a.user_id = $2) END
"""
_RECORDS = """
    SELECT r.*, u.display_name AS author_name, m.title AS meeting_title
    FROM records r
    JOIN clients c ON c.id = r.client_id AND c.org_id = r.org_id
    JOIN users u ON u.id = r.author_id
    LEFT JOIN meetings m ON m.id = r.meeting_id
    WHERE r.org_id = $1 AND CASE WHEN $3 = 'client'
      THEN c.user_id = $2 AND r.published_at IS NOT NULL
      ELSE (r.author_id = $2 OR r.published_at IS NOT NULL) AND EXISTS (
        SELECT 1 FROM client_access a WHERE a.client_id = c.id AND a.user_id = $2) END
"""


def _record(row: Any, user: AuthUser) -> PatientRecord:
    topic = topic_of(f"{row['title']}. {row['body']}") if user.role == "therapist" else None
    return PatientRecord(
        id=row["id"],
        client_id=row["client_id"],
        meeting_id=row["meeting_id"],
        meeting_title=row["meeting_title"],
        kind=row["kind"],
        title=row["title"],
        body=row["body"],
        author_name=row["author_name"],
        mine=row["author_id"] == user.id,
        published_at=row["published_at"],
        # A patient is told when a record was shared, not how long it sat unpublished.
        created_at=row["published_at"] if user.role == "client" else row["created_at"],
        updated_at=row["updated_at"],
        topics=[topic] if topic else [],
    )


def _meeting(row: Any, records: list[PatientRecord], now: datetime) -> Meeting:
    end = row["starts_at"] + timedelta(minutes=row["duration_min"])
    status: Any = "upcoming"
    if row["cancelled_at"]:
        status = "cancelled"
    elif row["session_state"]:
        status = row["session_state"]
    elif now > end + LATE:
        status = "missed"
    return Meeting(
        id=row["id"],
        client=ClientRef(id=row["client_id"], display_name=row["client_name"]),
        therapist_name=row["therapist_name"],
        title=row["title"],
        starts_at=row["starts_at"],
        duration_min=row["duration_min"],
        status=status,
        joinable=status == "open" or (status == "upcoming" and now >= row["starts_at"] - EARLY),
        session_id=row["session_id"],
        checkin=row["checkin"],
        records=records,
    )


async def records_of(user: AuthUser, client_id: str | None = None) -> list[PatientRecord]:
    rows = await pool().fetch(
        f"{_RECORDS} AND ($4::text IS NULL OR r.client_id = $4)"
        f" ORDER BY coalesce(r.published_at, r.created_at) DESC, r.id LIMIT {MAX_RECORDS}",
        user.org_id,
        user.id,
        user.role,
        client_id,
    )
    return [_record(r, user) for r in rows]


async def meetings_of(
    user: AuthUser, client_id: str | None = None, meeting_id: str | None = None
) -> list[Meeting]:
    rows = await pool().fetch(
        f"{_MEETINGS} AND ($4::text IS NULL OR m.client_id = $4)"
        " AND ($5::text IS NULL OR m.id = $5)"
        f" ORDER BY m.starts_at DESC, m.id LIMIT {MAX_MEETINGS}",
        user.org_id,
        user.id,
        user.role,
        client_id,
        meeting_id,
    )
    attached: dict[str | None, list[PatientRecord]] = {}
    for record in await records_of(user, client_id):
        attached.setdefault(record.meeting_id, []).append(record)
    now = datetime.now(UTC)
    return [_meeting(r, attached.get(r["id"], []), now) for r in reversed(rows)]


async def _one_meeting(user: AuthUser, meeting_id: str) -> Meeting:
    found = await meetings_of(user, meeting_id=meeting_id)
    if not found:
        raise not_found()
    return found[0]


# --- Calendar ---


@router.get("/meetings")
async def list_meetings(user: CurrentUser, client_id: str | None = None) -> MeetingList:
    """Everything on the caller's calendar, oldest first."""
    if client_id is not None:
        await client_for(user, client_id)
    return MeetingList(meetings=await meetings_of(user, client_id))


@router.post("/meetings", dependencies=[command])
async def schedule(body: MeetingBody, user: CurrentUser) -> Meeting:
    client = await client_for(user, body.client_id, "therapist")
    now = datetime.now(UTC)
    if not now - timedelta(minutes=5) <= body.starts_at <= now + timedelta(days=730):
        raise ApiException(422, "invalid_time", "Choose a time from now on, within two years.")
    meeting_id = new_id("mtg")
    async with pool().acquire() as conn, conn.transaction():
        await conn.execute(
            "INSERT INTO meetings (id, org_id, client_id, therapist_id, title, starts_at,"
            " duration_min) VALUES ($1, $2, $3, $4, $5, $6, $7)",
            meeting_id,
            user.org_id,
            client["id"],
            user.id,
            body.title,
            body.starts_at,
            body.duration_min,
        )
        await audit(conn, user.org_id, user.id, "meeting.scheduled", meeting_id)
    return await _one_meeting(user, meeting_id)


@router.post("/meetings/{meeting_id}/cancel", dependencies=[command])
async def cancel(meeting_id: str, user: CurrentUser) -> Meeting:
    await _one_meeting(user, meeting_id)
    require_role(user, "therapist")
    done = await pool().fetchval(
        "UPDATE meetings SET cancelled_at = coalesce(cancelled_at, now())"
        " WHERE id = $1 AND session_id IS NULL RETURNING id",
        meeting_id,
    )
    if done is None:
        raise ApiException(409, "already_started", "This meeting has already started.")
    await audit(pool(), user.org_id, user.id, "meeting.cancelled", meeting_id)
    return await _one_meeting(user, meeting_id)


@router.post("/meetings/{meeting_id}/join", dependencies=[command])
async def join(meeting_id: str, user: CurrentUser) -> MeetingJoin:
    """Whoever comes first opens the room. Nothing is recorded or captioned by opening it."""
    meeting = await _one_meeting(user, meeting_id)
    async with pool().acquire() as conn, conn.transaction():
        # Two people pressing Join together must end up in one room.
        row = await conn.fetchrow(
            "SELECT m.*, c.user_id AS client_user_id FROM meetings m"
            " JOIN clients c ON c.id = m.client_id WHERE m.id = $1 FOR UPDATE OF m",
            meeting_id,
        )
        if row is None:
            raise not_found()
        if row["session_id"] is None:
            if row["cancelled_at"] or meeting.status == "cancelled":
                raise ApiException(409, "meeting_cancelled", "This meeting was cancelled.")
            if meeting.status == "missed":
                raise ApiException(409, "meeting_over", "This meeting's time has passed.")
            if not meeting.joinable:
                raise ApiException(
                    409, "too_early", "You can join from 15 minutes before the start."
                )
            members = {row["therapist_id"]: "therapist"}
            if row["client_user_id"]:
                members[row["client_user_id"]] = "client"
            session_id = await add_session(
                conn,
                row["org_id"],
                row["client_id"],
                members,
                row["title"],
                get_settings().app_mode,
            )
            await conn.execute(
                "UPDATE meetings SET session_id = $2 WHERE id = $1", meeting_id, session_id
            )
            await audit(conn, user.org_id, user.id, "session.created", session_id)
            return MeetingJoin(session_id=session_id)
    if meeting.status == "ended":
        raise ApiException(409, "session_ended", "This meeting has ended.")
    return MeetingJoin(session_id=row["session_id"])


@router.post("/meetings/{meeting_id}/checkin", dependencies=[command])
async def check_in(meeting_id: str, body: CheckinBody, user: CurrentUser) -> Meeting:
    meeting = await _one_meeting(user, meeting_id)
    require_role(user, "client")
    if meeting.status not in ("upcoming", "open"):
        raise ApiException(409, "meeting_over", "You can check in until the meeting ends.")
    await pool().execute("UPDATE meetings SET checkin = $2 WHERE id = $1", meeting_id, body.rating)
    return await _one_meeting(user, meeting_id)


# --- Records ---


@router.get("/clients/{client_id}/records")
async def list_records(client_id: str, user: CurrentUser) -> RecordList:
    client = await client_for(user, client_id)
    return RecordList(records=await records_of(user, client["id"]))


async def _one_record(user: AuthUser, record_id: str) -> PatientRecord:
    row = await pool().fetchrow(
        f"{_RECORDS} AND r.id = $4", user.org_id, user.id, user.role, record_id
    )
    if row is None:
        raise not_found()
    return _record(row, user)


async def _own_record(user: AuthUser, record_id: str) -> PatientRecord:
    record = await _one_record(user, record_id)
    require_role(user, "therapist")
    if not record.mine:
        raise ApiException(403, "forbidden_role", "Only its author can change a record.")
    return record


@router.post("/clients/{client_id}/records", dependencies=[command])
async def add_record(client_id: str, body: RecordBody, user: CurrentUser) -> PatientRecord:
    client = await client_for(user, client_id, "therapist")
    meeting_id = body.meeting_id
    if body.session_id is not None:
        await session_for(user, body.session_id, "therapist")
        meeting_id = await pool().fetchval(
            "SELECT id FROM meetings WHERE session_id = $1", body.session_id
        )
    if meeting_id is not None:
        meeting = await _one_meeting(user, meeting_id)
        if meeting.client.id != client["id"]:
            raise not_found()
    record_id = new_id("rec")
    async with pool().acquire() as conn, conn.transaction():
        await conn.execute(
            "INSERT INTO records (id, org_id, client_id, author_id, meeting_id, kind, title, body,"
            " published_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $9 THEN now() END)",
            record_id,
            user.org_id,
            client["id"],
            user.id,
            meeting_id,
            body.kind,
            body.title,
            body.body,
            body.publish,
        )
        action = "record.published" if body.publish else "record.created"
        await audit(conn, user.org_id, user.id, action, record_id)
    return await _one_record(user, record_id)


@router.patch("/records/{record_id}", dependencies=[command])
async def edit_record(record_id: str, body: RecordPatch, user: CurrentUser) -> PatientRecord:
    await _own_record(user, record_id)
    async with pool().acquire() as conn, conn.transaction():
        changed = await conn.fetchval(
            "UPDATE records SET title = coalesce($2, title), body = coalesce($3, body),"
            " published_at = CASE WHEN $4::boolean IS NULL THEN published_at"
            "   WHEN $4 THEN coalesce(published_at, now()) END, updated_at = now() WHERE id = $1"
            " RETURNING id",
            record_id,
            body.title,
            body.body,
            body.publish,
        )
        if changed is None:  # deleted since it was looked up
            raise not_found()
        action = {None: "edited", True: "published", False: "unpublished"}[body.publish]
        await audit(conn, user.org_id, user.id, f"record.{action}", record_id)
    return await _one_record(user, record_id)


@router.delete("/records/{record_id}", status_code=204, dependencies=[command])
async def delete_record(record_id: str, user: CurrentUser) -> None:
    await _own_record(user, record_id)
    await pool().execute("DELETE FROM records WHERE id = $1", record_id)
    await audit(pool(), user.org_id, user.id, "record.deleted", record_id)


# --- Assistant ---


@router.post("/clients/{client_id}/ask", dependencies=[command])
async def ask(client_id: str, body: AskBody, user: CurrentUser) -> AskAnswer:
    """A plain search in question form. Questions and answers are not stored."""
    client = await client_for(user, client_id, "therapist")
    async with pool().acquire() as conn:
        return await answer(
            conn,
            client=client,
            question=body.question,
            user=user,
            records=await records_of(user, client["id"]),
            meetings=await meetings_of(user, client["id"]),
        )
