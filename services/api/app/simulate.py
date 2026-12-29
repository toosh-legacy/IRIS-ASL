"""python -m app.simulate: play mock_sessions.txt through the app and write mock.json.

Every session goes through the same routes a browser uses: plan a meeting, check in, join, consent,
captions, correct, note, end, approve the summary, share records. Only the recognizer is
replaced, by the typed script. So feelings, topics and summaries are what the app really produced
from fictional words. It runs on a throwaway embedded database, and never on DATABASE_URL.
Each patient is played by a process of their own, so the whole script takes as long as one story.
"""

import asyncio
import json
import os
import re
import secrets
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

os.environ |= {
    "APP_MODE": "fixture",
    "AUTH_MODE": "demo",
    "COMMANDS_PER_MINUTE": "1000000",
    # Rules and word matching only, so the result is the same on every machine and costs nothing.
    "LLM_PROVIDER": "off",
    "EMBEDDING_PROVIDER": "",
}

import asyncpg
import httpx

from app import db, providers
from app.config import ROOT, get_settings
from app.live import LiveSession, registry
from app.main import app
from app.providers import Phrase, ProviderUpdate
from app.security import issue_token, new_id

SOURCE = ROOT / "fixtures" / "mock_sessions.txt"
RESULT = ROOT / "fixtures" / "mock.json"
THERAPIST = "Dr. Mara Ellison"
SPEAKERS = {"T": "therapist", "C": "client"}


def parse(text: str) -> list[dict[str, Any]]:
    patients: list[dict[str, Any]] = []
    for number, raw in enumerate(text.splitlines(), 1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        mark, rest = line[0], line[1:].strip()
        if mark == "@":
            patients.append({"name": rest, "sessions": [], "other": []})
        elif mark == "=":
            days, checkin = rest.split(",")
            session = {"days_ago": int(days), "checkin": int(checkin), "lines": []}
            patients[-1]["sessions"].append(session | {"notes": [], "records": []})
        elif mark == "!":
            patients[-1]["sessions"][-1]["lines"][-1]["moment"] = rest
        elif mark == ">":
            key, title = rest.split(":", 1)
            patients[-1]["sessions"][-1]["lines"][-1]["want"] = [key, title.strip()]
        elif mark == "<":
            patients[-1]["sessions"][-1]["lines"][-1]["meets"] = rest
        elif mark in "+x?":
            days, title = rest.split(",", 1)
            ahead = int(days) if mark == "+" else -int(days)
            meeting = {"title": title.strip(), "in_days": ahead, "cancelled": mark == "x"}
            patients[-1]["other"].append(meeting)
        elif found := re.fullmatch(r"([TC])(\*?): ?(.+)|C\* (.+) => (.+)", line):
            speaker, _, said, misread, meant = found.groups()
            entry = {"speaker": SPEAKERS[speaker or "C"], "said": said or misread, "meant": meant}
            patients[-1]["sessions"][-1]["lines"].append(entry)
        elif line.startswith("N: "):
            patients[-1]["sessions"][-1]["notes"].append(line[3:])
        elif line.startswith("R "):
            kind, shared, title, body = (part.strip() for part in line[2:].split("|"))
            record: dict[str, Any] = {
                "kind": kind,
                "title": title,
                "body": body.replace("\\n", "\n"),
            }
            record["published"] = shared == "shared"
            patients[-1]["sessions"][-1]["records"].append(record)
        else:
            raise SystemExit(f"{SOURCE.name}:{number} is not understood: {line}")
    for patient in patients:
        lines = [line for session in patient["sessions"] for line in session["lines"]]
        wanted = {line["want"][0] for line in lines if "want" in line}
        if lost := {line["meets"] for line in lines if "meets" in line} - wanted:
            raise SystemExit(f"{patient['name']}: nobody wanted {', '.join(sorted(lost))}")
    return patients


class Recognizer:
    """Stands in for the provider and says exactly the scripted words."""

    def __init__(self) -> None:
        self.emit: dict[tuple[str, str], Any] = {}

    async def start(self, role: str, stream_id: str, emit: Any, *, session_id: str) -> Any:
        self.emit[session_id, role] = emit

        class Handle:
            async def stop(self) -> None:
                pass

        return Handle(), None

    async def say(self, session_id: str, role: str, phrase: Phrase) -> None:
        await self.emit[session_id, role](ProviderUpdate(phrases=[phrase]))


class Person:
    def __init__(self, http: httpx.AsyncClient, user_id: str) -> None:
        self._http = http
        self._headers = {"Authorization": f"Bearer {issue_token(user_id, 3600)}"}

    async def call(self, method: str, path: str, body: Any = None) -> Any:
        response = await self._http.request(method, path, json=body, headers=self._headers)
        if response.status_code >= 400:
            raise RuntimeError(f"{method} {path}: {response.status_code} {response.text}")
        return response.json() if response.content else None

    async def post(self, path: str, body: Any = None) -> Any:
        return await self.call("POST", path, body if body is not None else {})


async def idle(live: LiveSession) -> None:
    while work := {job.task for job in live.jobs.values()} | live.saves:
        await asyncio.wait(work)


async def play(
    recognizer: Recognizer,
    people: dict[str, Person],
    client_id: str,
    label: str,
    script: dict[str, Any],
) -> dict[str, Any]:
    therapist, client = people["therapist"], people["client"]
    soon = (datetime.now(UTC) + timedelta(minutes=1)).isoformat()
    plan = {"client_id": client_id, "title": label, "starts_at": soon}
    meeting = await therapist.post("/meetings", plan)
    await client.post(f"/meetings/{meeting['id']}/checkin", {"rating": script["checkin"]})
    for person in people.values():
        joined = await person.post(f"/meetings/{meeting['id']}/join")
    room = f"/sessions/{joined['session_id']}"
    for person in people.values():
        allowed = ("live_processing", "transcript_persistence", "memory_retrieval")
        await person.post(f"{room}/consent", {"scopes": dict.fromkeys(allowed, True)})
        await person.post(f"{room}/recognition/start")

    live = registry.get(joined["session_id"])
    if live is None:
        raise RuntimeError("the session is not live")
    pace = 46 * 60_000 // len(script["lines"])
    ids: list[str] = []
    for index, line in enumerate(script["lines"]):
        start = (60_000 + index * pace + (index * 7919) % 9000) // 1000 * 1000
        length = 2000 + len(line["said"].split()) // 3 * 1000
        phrase = Phrase(f"l{index}:0", line["said"], start, start + length, "final", closes=True)
        await recognizer.say(joined["session_id"], line["speaker"], phrase)
        await idle(live)
        shown = live.ordered_transcripts()[-1]
        ids.append(shown.utterance_id)
        if line["meant"]:
            path = f"/utterances/{shown.utterance_id}"
            change = {"action": "correct", "text": line["meant"]}
            change["expected_revision"] = shown.revision
            await people[line["speaker"]].call("PATCH", path, change)
            await idle(live)
        if "moment" in line:
            path = f"/clients/{client_id}/moments/{shown.utterance_id}"
            await therapist.call("PUT", path, {"title": line["moment"]})
        if "want" in line:
            key, title = line["want"]
            path = f"/clients/{client_id}/wants/{shown.utterance_id}"
            await therapist.call("PUT", path, {"title": title})
    for note in script["notes"]:
        await therapist.post(f"{room}/annotations", {"body": note})
    await therapist.post(f"{room}/end")
    draft = await therapist.call("GET", f"{room}/summary")
    change = {"items": draft["items"], "status": "approved", "expected_revision": draft["revision"]}
    await therapist.call("PATCH", f"{room}/summary", change)
    for record in script["records"]:
        body = {k: record[k] for k in ("kind", "title", "body")}
        body |= {"publish": record["published"], "meeting_id": meeting["id"]}
        await therapist.post(f"/clients/{client_id}/records", body)
    result = await stored(joined["session_id"], ids)
    # A want and the line that meets it may be months apart, so the script's own key joins them.
    for shown_line, line in zip(result["utterances"], script["lines"], strict=True):
        shown_line |= {k: line[k] for k in ("want", "meets") if k in line}
    return result | {
        "key": f"s{label.split()[-1]}",
        "label": label,
        "days_ago": script["days_ago"],
    }


async def stored(session_id: str, ids: list[str]) -> dict[str, Any]:
    """What the database holds for a session, with positions in place of ids."""
    pool = db.pool()
    lines = await pool.fetch(
        "SELECT * FROM utterances WHERE session_id = $1 ORDER BY t_start_ms", session_id
    )
    if [line["id"] for line in lines] != ids:
        raise RuntimeError("not every line was saved")
    place = {uid: index for index, uid in enumerate(ids)}
    utterances: list[dict[str, Any]] = [
        {k: line[k] for k in ("speaker", "topic", "corrected", "revision")}
        # Whole seconds: the few milliseconds the run itself took would change the file every time.
        | {k: line[k] // 1000 * 1000 for k in ("t_start_ms", "t_end_ms")}
        | {"text": line["approved_text"], "items": []}
        for line in lines
    ]
    for item in await pool.fetch(
        "SELECT * FROM context_items WHERE utterance_id = ANY($1) ORDER BY kind, value",
        ids,
    ):
        kept = ("kind", "value", "subject", "time_context", "source_span", "origin")
        utterances[place[item["utterance_id"]]]["items"].append({k: item[k] for k in kept})
    notes = await pool.fetch(
        "SELECT kind, body FROM annotations WHERE session_id = $1 ORDER BY created_at", session_id
    )
    moments = await pool.fetch(
        "SELECT utterance_id, title FROM moments WHERE utterance_id = ANY($1)", ids
    )
    for moment in moments:
        utterances[place[moment["utterance_id"]]]["moment"] = moment["title"]
    summary = await pool.fetchval("SELECT items FROM summaries WHERE session_id = $1", session_id)
    return {
        "utterances": utterances,
        "notes": [dict(note) for note in notes],
        "summary": [
            {"text": i["text"], "origin": i["origin"]}
            | {"cites": [place[uid] for uid in i["source_utterance_ids"]]}
            for i in summary
        ],
    }


async def add_people(names: list[str]) -> tuple[str, dict[str, tuple[str, str]]]:
    org, therapist = new_id("org"), new_id("usr")
    pool = db.pool()
    user = "INSERT INTO users (id, org_id, display_name, role) VALUES ($1, $2, $3, $4)"
    await pool.execute("INSERT INTO organizations (id, name) VALUES ($1, 'Simulation')", org)
    await pool.execute(user, therapist, org, THERAPIST, "therapist")
    found = {}
    for name in names:
        user_id, client_id = new_id("usr"), new_id("cli")
        await pool.execute(user, user_id, org, name, "client")
        await pool.execute(
            "INSERT INTO clients (id, org_id, user_id, display_name) VALUES ($1, $2, $3, $4)",
            client_id,
            org,
            user_id,
            name,
        )
        await pool.execute(
            "INSERT INTO client_access (client_id, user_id) VALUES ($1, $2)", client_id, therapist
        )
        found[name] = (user_id, client_id)
    return therapist, found


async def simulate(patient: dict[str, Any]) -> dict[str, Any]:
    recognizer = Recognizer()
    providers.start_stream = recognizer.start  # type: ignore[assignment]
    therapist_id, ids = await add_people([patient["name"]])
    user_id, client_id = ids[patient["name"]]
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://sim/api") as http:
        people = {"client": Person(http, user_id), "therapist": Person(http, therapist_id)}
        sessions, meetings = [], []
        for number, script in enumerate(patient["sessions"], 1):
            label = f"Session {number}"
            sessions.append(await play(recognizer, people, client_id, label, script))
            meetings.append(
                {"session": label, "checkin": script["checkin"], "records": script["records"]}
            )
    return {"display_name": patient["name"], "sessions": sessions, "meetings": meetings}


async def play_one(patient: dict[str, Any], result: Path) -> None:
    name = f"signmind_simulate_{secrets.token_hex(4)}"
    url = await db.embedded_url(name)
    get_settings().database_url = url
    try:
        async with app.router.lifespan_context(app):
            data = await simulate(patient)
    finally:
        admin = await asyncpg.connect(url.rsplit("/", 1)[0] + "/postgres")
        await admin.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
        await admin.close()
    # noqa: ASYNC240 - a small write on the way out of the process, nothing left to block.
    result.write_text(json.dumps(data), encoding="utf-8")  # noqa: ASYNC240


def main() -> None:
    patients = parse(SOURCE.read_text(encoding="utf-8"))
    if len(sys.argv) == 3:
        asyncio.run(play_one(patients[int(sys.argv[1])], Path(sys.argv[2])))
        return
    # Started once here, so that the processes below find it running.
    asyncio.run(db.embedded_url("postgres"))
    with tempfile.TemporaryDirectory() as folder, ThreadPoolExecutor(len(patients)) as pool:
        results = [Path(folder) / f"{index}.json" for index in range(len(patients))]
        commands = [
            [sys.executable, "-m", "app.simulate", str(index), str(result)]
            for index, result in enumerate(results)
        ]
        for done in pool.map(lambda command: subprocess.run(command, check=False), commands):  # noqa: S603
            if done.returncode:
                raise SystemExit("A story could not be played. Nothing was written.")
        clients = [json.loads(result.read_text(encoding="utf-8")) for result in results]
    for index, (client, patient) in enumerate(zip(clients, patients, strict=True)):
        client["key"] = client["display_name"].split()[0].lower() if index else "primary"
        client["meetings"] += [*([] if index else [{"current": True}]), *patient["other"]]
    data: dict[str, Any] = {
        "notice": "Generated by app/simulate.py from mock_sessions.txt. Entirely fictional: typed"
        " words, not real signing, not provider output, not advice.",
        "therapist": {"key": "therapist", "display_name": THERAPIST},
        "clients": clients,
        "current_session_label": f"Session {len(clients[0]['sessions']) + 1}",
    }
    text = json.dumps(data, indent=1, ensure_ascii=False) + "\n"
    RESULT.write_text(text, encoding="utf-8", newline="\n")
    sessions = [s for c in data["clients"] for s in c["sessions"]]
    lines = [u for s in sessions for u in s["utterances"]]
    feelings = sum(i["kind"] == "reported_feeling" for u in lines for i in u["items"])
    print(
        f"{RESULT.name}: {len(data['clients'])} patients, {len(sessions)} sessions,"
        f" {len(lines)} lines, {feelings} stated feelings"
    )


if __name__ == "__main__":
    main()
