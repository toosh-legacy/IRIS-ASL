import json
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from app.config import ROOT, get_settings
from app.models.contracts import SCOPES
from app.security import new_id
from app.services.retention import index_quietly


@dataclass(frozen=True)
class SeedResult:
    therapist_id: str
    client_id: str
    client_user_id: str
    session_id: str


async def add_session(
    conn: Any,
    org_id: str,
    client_id: str,
    members: dict[str, str],
    label: str,
    mode: str,
    started_at: datetime | None = None,
    ended_at: datetime | None = None,
) -> str:
    """members maps user id to role."""
    session_id = new_id("ses")
    await conn.execute(
        "INSERT INTO sessions (id, org_id, client_id, label, mode, state, started_at, ended_at)"
        " VALUES ($1, $2, $3, $4, $5, $6, coalesce($7, now()), $8)",
        session_id,
        org_id,
        client_id,
        label,
        mode,
        "ended" if ended_at else "open",
        started_at,
        ended_at,
    )
    await conn.executemany(
        "INSERT INTO session_members (session_id, user_id, role) VALUES ($1, $2, $3)",
        [(session_id, user_id, role) for user_id, role in members.items()],
    )
    return session_id


async def add_meeting(conn: Any, *, session_id: str, therapist_id: str) -> str:
    """Put a session on the calendar, at the time it started."""
    meeting_id = new_id("mtg")
    await conn.execute(
        "INSERT INTO meetings (id, org_id, client_id, therapist_id, title, starts_at, session_id)"
        " SELECT $1, org_id, client_id, $3, label, started_at, id FROM sessions WHERE id = $2",
        meeting_id,
        session_id,
        therapist_id,
    )
    return meeting_id


async def _add_user(conn: Any, org_id: str, name: str, role: str) -> str:
    user_id = new_id("usr")
    await conn.execute(
        "INSERT INTO users (id, org_id, display_name, role) VALUES ($1, $2, $3, $4)",
        user_id,
        org_id,
        name,
        role,
    )
    return user_id


async def clone_seed(conn: Any, org_id: str) -> SeedResult:
    """Copy the fictional history into an organisation, with fresh ids, and open a session."""
    seed = json.loads((ROOT / "fixtures" / "seed.json").read_text(encoding="utf-8"))
    portal = json.loads((ROOT / "fixtures" / "portal.json").read_text(encoding="utf-8"))
    today = datetime.now(UTC).replace(hour=15, minute=0, second=0, microsecond=0)
    therapist_id = await _add_user(conn, org_id, seed["therapist"]["display_name"], "therapist")
    result: SeedResult | None = None
    for client in seed["clients"]:
        client_id = new_id("cli")
        # Clients without a login still own a user row: words and consent need an owner.
        user_id = await _add_user(conn, org_id, client["display_name"], "client")
        await conn.execute(
            "INSERT INTO clients (id, org_id, user_id, display_name) VALUES ($1, $2, $3, $4)",
            client_id,
            org_id,
            user_id,
            client["display_name"],
        )
        await conn.execute(
            "INSERT INTO client_access (client_id, user_id) VALUES ($1, $2)",
            client_id,
            therapist_id,
        )
        members = {therapist_id: "therapist", user_id: "client"}
        rooms: dict[str, str] = {}
        for session in client["sessions"]:
            started = today - timedelta(days=session["days_ago"])
            session_id = await add_session(
                conn,
                org_id,
                client_id,
                members,
                session["label"],
                "fixture",
                started,
                started + timedelta(minutes=50),
            )
            rooms[session["label"]] = session_id
            await conn.executemany(
                "INSERT INTO consents (session_id, participant_id, scope, granted, version)"
                " VALUES ($1, $2, $3, $4, 1)",
                [(session_id, user_id, scope, scope != "clip_retention") for scope in SCOPES],
            )
            for line in session["utterances"]:
                await _add_line(conn, org_id, client_id, session_id, user_id, started, line)
        if client["key"] == "primary":
            current = await add_session(
                conn,
                org_id,
                client_id,
                members,
                seed["current_session_label"],
                get_settings().app_mode,
            )
            rooms["current"] = current
            result = SeedResult(therapist_id, client_id, user_id, current)
        for meeting in portal[client["key"]]["meetings"]:
            await _add_portal_meeting(conn, org_id, client_id, therapist_id, rooms, meeting)
    if result is None:
        raise RuntimeError("fixtures/seed.json has no primary client")
    return result


async def _add_portal_meeting(
    conn: Any,
    org_id: str,
    client_id: str,
    therapist_id: str,
    rooms: dict[str, str],
    meeting: dict[str, Any],
) -> None:
    room = rooms["current"] if meeting.get("current") else rooms.get(meeting.get("session", ""))
    if room is None:
        meeting_id = new_id("mtg")
        await conn.execute(
            "INSERT INTO meetings (id, org_id, client_id, therapist_id, title, starts_at)"
            " VALUES ($1, $2, $3, $4, $5, $6)",
            meeting_id,
            org_id,
            client_id,
            therapist_id,
            meeting["title"],
            datetime.now(UTC).replace(hour=15, minute=0, second=0, microsecond=0)
            + timedelta(days=meeting["in_days"]),
        )
        return
    meeting_id = await add_meeting(conn, session_id=room, therapist_id=therapist_id)
    await conn.execute(
        "UPDATE meetings SET checkin = $2 WHERE id = $1", meeting_id, meeting.get("checkin")
    )
    await conn.executemany(
        "INSERT INTO records (id, org_id, client_id, author_id, meeting_id, kind, title, body,"
        " published_at, created_at, updated_at)"
        " SELECT $1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $9 THEN t.at END, t.at, t.at"
        " FROM (SELECT starts_at + interval '1 hour' AS at FROM meetings WHERE id = $5) t",
        [
            (
                new_id("rec"),
                org_id,
                client_id,
                therapist_id,
                meeting_id,
                record["kind"],
                record["title"],
                record["body"],
                record["published"],
            )
            for record in meeting.get("records", [])
        ],
    )


async def _add_line(
    conn: Any,
    org_id: str,
    client_id: str,
    session_id: str,
    speaker_id: str,
    started: datetime,
    line: dict[str, Any],
) -> None:
    utterance_id = new_id("utt")
    await conn.execute(
        "INSERT INTO utterances (id, org_id, client_id, session_id, speaker_id, speaker, source,"
        " source_language, t_start_ms, t_end_ms, occurred_at, revision, approved_text, topic)"
        " VALUES ($1, $2, $3, $4, $5, $6, 'fixture', 'ase', $7, $8, $9, 1, $10, $11)",
        utterance_id,
        org_id,
        client_id,
        session_id,
        speaker_id,
        line["speaker"],
        line["t_start_ms"],
        line["t_end_ms"],
        started + timedelta(milliseconds=line["t_start_ms"]),
        line["text"],
        line["topic"],
    )
    await conn.executemany(
        "INSERT INTO context_items (id, utterance_id, source_revision, kind, value, subject,"
        " time_context, source_span, origin, verification)"
        " VALUES ($1, $2, 1, $3, $4, 'client', $5, $6, 'fixture', 'confirmed')",
        [
            (
                new_id("ctx"),
                utterance_id,
                item["kind"],
                item["value"],
                item["time_context"],
                item["source_span"],
            )
            for item in line["items"]
        ],
    )
    await index_quietly(conn, utterance_id, 1, line["text"], line["topic"])
