"""Reminders on a patient's calendar: their own, or set for them by their therapist.

Nothing said in a call ever becomes one. A therapist sees only those they set, never the
patient's own.
"""

from typing import Any

from fastapi import APIRouter, Depends

from app.access import client_for, require_role
from app.db import pool
from app.errors import ApiException, not_found
from app.models.contracts import ClientRef, Reminder, ReminderBody, ReminderList, ReminderPatch
from app.security import AuthUser, CurrentUser, command_limit, new_id

MAX_REMINDERS = 500

router = APIRouter()
command = Depends(command_limit)

# $3 is the caller's role.
_REMINDERS = """
    SELECT r.*, c.display_name AS client_name, u.display_name AS set_by, r.user_id = $2 AS mine
    FROM reminders r
    JOIN clients c ON c.id = r.client_id AND c.org_id = r.org_id
    JOIN users u ON u.id = r.user_id
    WHERE r.org_id = $1 AND CASE WHEN $3 = 'client' THEN c.user_id = $2
      ELSE r.user_id = $2 AND EXISTS (
        SELECT 1 FROM client_access a WHERE a.client_id = r.client_id AND a.user_id = $2) END
"""


def _reminder(row: Any) -> Reminder:
    return Reminder(
        client=ClientRef(id=row["client_id"], display_name=row["client_name"]),
        done=row["done_at"] is not None,
        **{k: row[k] for k in ("id", "kind", "title", "due_at", "set_by", "mine")},
    )


async def _one(user: AuthUser, reminder_id: str) -> Reminder:
    row = await pool().fetchrow(
        f"{_REMINDERS} AND r.id = $4", user.org_id, user.id, user.role, reminder_id
    )
    if row is None:
        raise not_found()
    return _reminder(row)


@router.get("/reminders")
async def list_reminders(user: CurrentUser, client_id: str | None = None) -> ReminderList:
    """Oldest first. With a patient: only those on that patient's calendar."""
    if client_id is not None:
        await client_for(user, client_id)
    rows = await pool().fetch(
        f"{_REMINDERS} AND ($4::text IS NULL OR r.client_id = $4)"
        f" ORDER BY r.due_at DESC, r.id LIMIT {MAX_REMINDERS}",
        user.org_id,
        user.id,
        user.role,
        client_id,
    )
    return ReminderList(reminders=[_reminder(r) for r in reversed(rows)])


@router.post("/reminders", dependencies=[command])
async def add_reminder(body: ReminderBody, user: CurrentUser) -> Reminder:
    client_id = body.client_id
    if user.role == "client":
        if client_id is not None:
            raise ApiException(403, "forbidden_role", "Your reminders go on your own calendar.")
        client_id = await pool().fetchval(
            "SELECT id FROM clients WHERE user_id = $1 AND org_id = $2", user.id, user.org_id
        )
        if client_id is None:
            raise not_found()
    elif client_id is None:
        raise ApiException(422, "client_required", "Choose who the reminder is for.")
    else:
        await client_for(user, client_id, "therapist")
    held = await pool().fetchval("SELECT count(*) FROM reminders WHERE user_id = $1", user.id)
    if held >= MAX_REMINDERS:
        raise ApiException(409, "too_many", "Delete some old reminders first.")
    reminder_id = new_id("rem")
    await pool().execute(
        "INSERT INTO reminders (id, org_id, user_id, client_id, kind, title, due_at)"
        " VALUES ($1, $2, $3, $4, $5, $6, $7)",
        reminder_id,
        user.org_id,
        user.id,
        client_id,
        body.kind,
        body.title,
        body.due_at,
    )
    return await _one(user, reminder_id)


@router.patch("/reminders/{reminder_id}", dependencies=[command])
async def mark_reminder(reminder_id: str, body: ReminderPatch, user: CurrentUser) -> Reminder:
    await _one(user, reminder_id)
    require_role(user, "client")
    await pool().execute(
        "UPDATE reminders SET done_at = CASE WHEN $2 THEN coalesce(done_at, now()) END"
        " WHERE id = $1",
        reminder_id,
        body.done,
    )
    return await _one(user, reminder_id)


@router.delete("/reminders/{reminder_id}", status_code=204, dependencies=[command])
async def delete_reminder(reminder_id: str, user: CurrentUser) -> None:
    if not (await _one(user, reminder_id)).mine:
        raise ApiException(403, "not_yours", "Your therapist set this one. You can tick it off.")
    await pool().execute("DELETE FROM reminders WHERE id = $1", reminder_id)
