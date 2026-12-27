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


def _load(name: str) -> Any:
    return json.loads((ROOT / "fixtures" / name).read_text(encoding="utf-8"))


def dataset() -> dict[str, Any]:
    """The full mock history, or the handful of lines the tests count on."""
    if get_settings().demo_data == "full":
        return _load("mock.json")
    seed, portal = _load("seed.json"), _load("portal.json")
    for client in seed["clients"]:
        client["meetings"] = portal[client["key"]]["meetings"]
    return seed


async def clone_seed(conn: Any, org_id: str) -> SeedResult:
    """Copy the fictional history into an organisation, with fresh ids, and open a session.

    Lines, items, notes and records go in as batches: one round trip each, not one per row, so this
    stays quick when the database is far away.
    """
    seed = dataset()
    today = datetime.now(UTC).replace(hour=15, minute=0, second=0, microsecond=0)
    therapist_id = await _add_user(conn, org_id, seed["therapist"]["display_name"], "therapist")
    result: SeedResult | None = None
    batch = _Batch(org_id, therapist_id)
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
        rooms: dict[str, tuple[str, datetime]] = {}
        for session in client["sessions"]:
            started = today - timedelta(days=session["days_ago"])
            rooms[session["label"]] = batch.session(client_id, user_id, session, started)
        if client["key"] == "primary":
            now = datetime.now(UTC)
            label, mode = seed["current_session_label"], get_settings().app_mode
            rooms["current"] = (batch.room(client_id, user_id, label, mode, now, None), now)
            result = SeedResult(therapist_id, client_id, user_id, rooms["current"][0])
        for meeting in client["meetings"]:
            batch.meeting(client_id, meeting, rooms, today)
        if client["key"] == "primary":
            batch.extras(client_id, user_id, _load("extras.json"), today)
    if result is None:
        raise RuntimeError("the sample data has no primary client")
    await batch.write(conn)
    if len(batch.lines) < 50:
        # A vector is one paid request. Lines without one are ranked by their words.
        for line in batch.lines:
            await index_quietly(conn, line[0], line[12], line[13], line[14])
    return result


class _Batch:
    """Rows for one organisation, collected first and written table by table."""

    def __init__(self, org_id: str, therapist_id: str) -> None:
        self.org_id, self.therapist_id = org_id, therapist_id
        self.rows: dict[str, list[tuple[Any, ...]]] = {}
        # Joined at the end, because the line that meets a want comes in a later session.
        self.wants: dict[tuple[str, str], tuple[str, str, datetime]] = {}
        self.met: dict[tuple[str, str], str] = {}

    @property
    def lines(self) -> list[tuple[Any, ...]]:
        return self.rows.get("utterances", [])

    def add(self, table: str, *values: Any) -> None:
        self.rows.setdefault(table, []).append(values)

    def room(
        self,
        client_id: str,
        user_id: str,
        label: str,
        mode: str,
        started: datetime,
        ended: datetime | None,
    ) -> str:
        session_id = new_id("ses")
        state = "ended" if ended else "open"
        self.add("sessions", session_id, self.org_id, client_id, label, mode, state, started, ended)
        self.add("session_members", session_id, self.therapist_id, "therapist")
        self.add("session_members", session_id, user_id, "client")
        return session_id

    def session(
        self, client_id: str, user_id: str, session: dict[str, Any], started: datetime
    ) -> tuple[str, datetime]:
        ended = started + timedelta(minutes=50)
        session_id = self.room(client_id, user_id, session["label"], "fixture", started, ended)
        speakers = {"client": user_id, "therapist": self.therapist_id}
        for speaker in {"client"} | {line["speaker"] for line in session["utterances"]}:
            for scope in SCOPES:
                granted = scope != "clip_retention"
                self.add("consents", session_id, speakers[speaker], scope, granted, 1)
        ids = []
        for line in session["utterances"]:
            uid, revision = new_id("utt"), line.get("revision", 1)
            ids.append(uid)
            self.add(
                "utterances",
                *(uid, self.org_id, client_id, session_id, speakers[line["speaker"]]),
                *(line["speaker"], "fixture", "ase" if line["speaker"] == "client" else "en"),
                *(line["t_start_ms"], line["t_end_ms"]),
                started + timedelta(milliseconds=line["t_start_ms"]),
                line.get("corrected", False),
                *(revision, line["text"], line["topic"]),
            )
            for item in line["items"]:
                self.add(
                    "context_items",
                    *(new_id("ctx"), uid, revision, item["kind"], item["value"]),
                    *(item.get("subject", "client"), item["time_context"], item["source_span"]),
                    *(item.get("origin", "fixture"), "confirmed"),
                )
            if title := line.get("moment"):
                self.add("moments", self.org_id, client_id, self.therapist_id, uid, title, ended)
            if want := line.get("want"):
                self.wants[client_id, want[0]] = (uid, want[1], ended)
            if key := line.get("meets"):
                self.met[client_id, key] = uid
        for note in session.get("notes", []):
            values = (note["kind"], note["body"], ended, ended)
            self.add("annotations", new_id("ann"), session_id, self.therapist_id, *values)
        if summary := session.get("summary"):
            items = [
                {"id": new_id("item"), "text": item["text"], "origin": item["origin"]}
                | {"source_utterance_ids": [ids[place] for place in item["cites"]]}
                for item in summary
            ]
            self.add("summaries", session_id, items, "approved", self.therapist_id, ended)
        return session_id, started

    def meeting(
        self,
        client_id: str,
        meeting: dict[str, Any],
        rooms: dict[str, tuple[str, datetime]],
        today: datetime,
    ) -> None:
        room = "current" if meeting.get("current") else meeting.get("session")
        session_id, starts = rooms[room] if room else (None, None)
        title = room
        if room == "current":
            title = next(row[3] for row in self.rows["sessions"] if row[0] == session_id)
        if starts is None:
            starts, title = today + timedelta(days=meeting["in_days"]), meeting["title"]
        meeting_id = new_id("mtg")
        cancelled = starts - timedelta(days=1) if meeting.get("cancelled") else None
        self.add(
            "meetings",
            *(meeting_id, self.org_id, client_id, self.therapist_id, title, starts),
            *(session_id, meeting.get("checkin"), cancelled),
        )
        written = starts + timedelta(hours=1)
        for record in meeting.get("records", []):
            self.add(
                "records",
                *(new_id("rec"), self.org_id, client_id, self.therapist_id, meeting_id),
                *(record["kind"], record["title"], record["body"]),
                *(written if record["published"] else None, written, written),
            )

    def extras(self, client_id: str, user_id: str, extras: dict[str, Any], today: datetime) -> None:
        for entry in extras["reminders"]:
            due = today + timedelta(days=entry["in_days"])
            self.add(
                "reminders",
                *(new_id("rem"), self.org_id),
                self.therapist_id if entry["for"] == "therapist" else user_id,
                client_id if entry.get("client") else None,
                *(entry["title"], due, due if entry.get("done") else None),
            )
        if get_settings().demo_data != "full":
            return
        for record in extras["shared_outside_a_meeting"]:
            written = today - timedelta(days=record["days_ago"])
            self.add(
                "records",
                *(new_id("rec"), self.org_id, client_id, self.therapist_id, None),
                *(record["kind"], record["title"], record["body"], written, written, written),
            )

    async def write(self, conn: Any) -> None:
        for (client_id, key), (uid, title, named) in self.wants.items():
            met_by = self.met.get((client_id, key))
            self.add(
                "wants", self.org_id, client_id, self.therapist_id, uid, title, met_by, named
            )
        for table, columns in _COLUMNS.items():
            if rows := self.rows.get(table):
                marks = ", ".join(f"${n}" for n in range(1, len(rows[0]) + 1))
                await conn.executemany(
                    f"INSERT INTO {table} ({columns}) VALUES ({marks})",  # noqa: S608
                    rows,
                )


# Parents before children.
_COLUMNS = {
    "sessions": "id, org_id, client_id, label, mode, state, started_at, ended_at",
    "session_members": "session_id, user_id, role",
    "consents": "session_id, participant_id, scope, granted, version",
    "utterances": "id, org_id, client_id, session_id, speaker_id, speaker, source,"
    " source_language, t_start_ms, t_end_ms, occurred_at, corrected, revision, approved_text,"
    " topic",
    "context_items": "id, utterance_id, source_revision, kind, value, subject, time_context,"
    " source_span, origin, verification",
    "moments": "org_id, client_id, user_id, utterance_id, title, created_at",
    "wants": "org_id, client_id, user_id, utterance_id, title, met_by, created_at",
    "annotations": "id, session_id, author_id, kind, body, created_at, updated_at",
    "summaries": "session_id, items, status, approved_by, updated_at",
    "meetings": "id, org_id, client_id, therapist_id, title, starts_at, session_id, checkin,"
    " cancelled_at",
    "records": "id, org_id, client_id, author_id, meeting_id, kind, title, body, published_at,"
    " created_at, updated_at",
    "reminders": "id, org_id, user_id, client_id, title, due_at, done_at",
}
