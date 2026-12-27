"""Reminders on a person's own calendar. Nobody else can see them, not even their therapist."""

from typing import Any

from fastapi import APIRouter, Depends

from app.access import client_for
from app.db import pool
from app.errors import ApiException, not_found
from app.models.contracts import ClientRef, Reminder, ReminderBody, ReminderList, ReminderPatch
from app.security import AuthUser, CurrentUser, command_limit, new_id

MAX_REMINDERS = 500

router = APIRouter()
command = Depends(command_limit)

# A therapist who loses access to a patient also loses the reminders that name them.
_REMINDERS = """
    SELECT r.*, c.display_name AS client_name
    FROM reminders r
    LEFT JOIN clients c ON c.id = r.client_id AND c.org_id = r.org_id
    WHERE r.org_id = $1 AND r.user_id = $2 AND (r.client_id IS NULL OR EXISTS (
      SELECT 1 FROM client_access a WHERE a.client_id = r.client_id AND a.user_id = $2))
"""


def _reminder(row: Any) -> Reminder:
    client = row["client_id"] and ClientRef(id=row["client_id"], display_name=row["client_name"])
    return Reminder(
        id=row["id"],
        client=client or None,
        title=row["title"],
        due_at=row["due_at"],
        done=row["done_at"] is not None,
    )


async def _one(user: AuthUser, reminder_id: str) -> Reminder:
    row = await pool().fetchrow(f"{_REMINDERS} AND r.id = $3", user.org_id, user.id, reminder_id)
    if row is None:
        raise not_found()
    return _reminder(row)


@router.get("/reminders")
async def list_reminders(user: CurrentUser, client_id: str | None = None) -> ReminderList:
    """The caller's own, oldest first. With a patient: only those that name them."""
    if client_id is not None:
        await client_for(user, client_id)
    rows = await pool().fetch(
        f"{_REMINDERS} AND ($3::text IS NULL OR r.client_id = $3)"
        f" ORDER BY r.due_at DESC, r.id LIMIT {MAX_REMINDERS}",
        user.org_id,
        user.id,
        client_id,
    )
    return ReminderList(reminders=[_reminder(r) for r in reversed(rows)])


@router.post("/reminders", dependencies=[command])
async def add_reminder(body: ReminderBody, user: CurrentUser) -> Reminder:
    if body.client_id is not None:
        await client_for(user, body.client_id, "therapist")
    held = await pool().fetchval("SELECT count(*) FROM reminders WHERE user_id = $1", user.id)
    if held >= MAX_REMINDERS:
        raise ApiException(409, "too_many", "Delete some old reminders first.")
    reminder_id = new_id("rem")
    await pool().execute(
        "INSERT INTO reminders (id, org_id, user_id, client_id, title, due_at)"
        " VALUES ($1, $2, $3, $4, $5, $6)",
        reminder_id,
        user.org_id,
        user.id,
        body.client_id,
        body.title,
        body.due_at,
    )
    return await _one(user, reminder_id)


@router.patch("/reminders/{reminder_id}", dependencies=[command])
async def mark_reminder(reminder_id: str, body: ReminderPatch, user: CurrentUser) -> Reminder:
    await _one(user, reminder_id)
    await pool().execute(
        "UPDATE reminders SET done_at = CASE WHEN $2 THEN coalesce(done_at, now()) END"
        " WHERE id = $1",
        reminder_id,
        body.done,
    )
    return await _one(user, reminder_id)


@router.delete("/reminders/{reminder_id}", status_code=204, dependencies=[command])
async def delete_reminder(reminder_id: str, user: CurrentUser) -> None:
    await _one(user, reminder_id)
    await pool().execute("DELETE FROM reminders WHERE id = $1", reminder_id)
