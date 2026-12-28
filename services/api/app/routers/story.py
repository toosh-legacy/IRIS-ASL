"""The therapist's view of one person's story, and the two things they can decide in it."""

import asyncio
from datetime import timedelta
from typing import Any

from fastapi import APIRouter, Depends

from app.access import client_for, session_for
from app.db import pool
from app.errors import ApiException, not_found
from app.live import LiveSession, registry
from app.models.contracts import (
    Agreed,
    Evidence,
    Goal,
    Insights,
    MomentBody,
    Reading,
    ReadingLink,
    Story,
    Theme,
    ToDo,
    ToneBody,
    Want,
    WantBody,
)
from app.pipeline import insights as history
from app.pipeline.families import FAMILIES
from app.pipeline.retrieve import load_evidence
from app.pipeline.story import tell
from app.routers.portal import meetings_of, records_of
from app.routers.reminders import list_reminders
from app.security import AuthUser, CurrentUser, command_limit

router = APIRouter()
command = Depends(command_limit)


async def _line(conn: Any, client: Any, utterance_id: str) -> Evidence:
    """One approved line, held so that a deletion at the same moment cannot fail the insert."""
    found = await load_evidence(
        conn, org_id=client["org_id"], client_id=client["id"], ids=[utterance_id]
    )
    if (
        not found
        or found[0].speaker != "client"
        or not await conn.fetchval(
            "SELECT 1 FROM utterances WHERE id = $1 FOR KEY SHARE", utterance_id
        )
    ):
        raise not_found()
    return found[0]


@router.get("/clients/{client_id}/story")
async def story(client_id: str, user: CurrentUser) -> Story:
    return (await _told(client_id, user))[1]


async def _told(
    client_id: str, user: AuthUser, without: str | None = None
) -> tuple[list[Evidence], Story]:
    """The approved lines and the story they make. `without` leaves one session out."""
    client = await client_for(user, client_id, "therapist")
    async with pool().acquire() as conn:
        lines = [
            line
            for line in await load_evidence(conn, org_id=client["org_id"], client_id=client["id"])
            if line.session_id != without
        ]
        own = (user.id, client["id"])
        moments = await conn.fetch(
            "SELECT utterance_id, title FROM moments WHERE user_id = $1 AND client_id = $2", *own
        )
        wants = await conn.fetch(
            "SELECT utterance_id, title, met_by FROM wants WHERE user_id = $1 AND client_id = $2",
            *own,
        )
        tones = await conn.fetch(
            "SELECT * FROM tone_reviews WHERE user_id = $1 AND client_id = $2", *own
        )
    told = await asyncio.to_thread(
        tell,
        lines,
        client["display_name"].split()[0],
        {r["utterance_id"]: r["title"] for r in moments},
        {r["utterance_id"]: (r["source_revision"], r["family"], r["accepted"]) for r in tones},
    )
    told.wants = open_to(lines, [Want(**dict(r)) for r in wants])
    return lines, told


@router.get("/clients/{client_id}/insights")
async def insights(client_id: str, user: CurrentUser, without: str | None = None) -> Insights:
    """What the visits so far say. During a call, `without` is that call."""
    (lines, told), meetings, records, reminders = await asyncio.gather(
        _told(client_id, user, without),
        meetings_of(user, client_id),
        records_of(user, client_id),
        list_reminders(user, client_id),
    )
    checkins = {m.session_id: m.checkin for m in meetings if m.session_id}
    visits = history.visits(lines, told, checkins)
    kinds, themes = history.kinds(lines, told), history.themes(lines, told)[: history.THEMES]
    said = {line.utterance_id: line for line in lines}
    plan = next((r for r in records if r.kind == "plan" and r.published_at), None)
    return Insights(
        visits=visits,
        kinds=kinds,
        themes=themes,
        goals=[
            Goal(
                title=want.title,
                said_at=said[want.utterance_id].occurred_at,
                met_at=said[want.met_by].occurred_at if want.met_by else None,
                text=said[want.met_by or want.utterance_id].text,
            )
            for want in told.wants
        ],
        good_times=history.good_times(lines, told)[: history.GOOD],
        plan=Agreed(title=plan.title, body=plan.body, shared_at=plan.published_at)
        if plan and plan.published_at
        else None,
        to_do=[ToDo(title=r.title, due_at=r.due_at, done=r.done) for r in reminders.reminders[-3:]],
        progress=history.moving(visits),
        returning=history.returning(kinds, len(visits)),
        around=history.around(themes),
    )


def _spoken(live: LiveSession) -> list[Evidence]:
    """What is on the caption strip now, reviewed or not. Nothing here is saved."""
    return [
        Evidence(
            utterance_id=line.utterance_id,
            session_id=live.id,
            session_label=live.label,
            occurred_at=live.started_at + timedelta(milliseconds=line.t_start_ms),
            t_start_ms=line.t_start_ms,
            speaker=line.speaker,
            text=line.text,
            revision=line.revision,
            verification=line.verification,
            items=context.items if (context := live.contexts.get(line.utterance_id)) else [],
        )
        for line in live.ordered_transcripts()
        if line.state in ("settled", "corrected")
    ]


@router.get("/sessions/{session_id}/reading")
async def reading(session_id: str, user: CurrentUser) -> Reading:
    """For the therapist's panel during a call. Earlier meetings only count while the client
    allows memory in this one."""
    session = await session_for(user, session_id, "therapist")
    live = await registry.open(session_id)
    now = _spoken(live)
    said = [line for line in now if line.speaker == "client"]
    if not said:
        return Reading()
    client_id = session["client_id"]
    before: list[Evidence] = []
    wants: list[Want] = []
    if live.memory_allowed:
        async with pool().acquire() as conn:
            found = await load_evidence(conn, org_id=session["org_id"], client_id=client_id)
            before = [line for line in found if line.session_id != session_id]
            rows = await conn.fetch(
                "SELECT utterance_id, title, met_by FROM wants"
                " WHERE user_id = $1 AND client_id = $2",
                *(user.id, client_id),
            )
        wants = [w for w in open_to(before, [Want(**dict(r)) for r in rows]) if not w.met_by]
    name = session["client_name"].split()[0]
    told = await asyncio.to_thread(tell, [*before, *now], name)
    latest, here = said[-1], {line.utterance_id for line in said}
    lines = {line.utterance_id: line for line in (*before, *now)}
    return Reading(
        utterance_id=latest.utterance_id,
        text=latest.text,
        points=[p for p in told.points if p.utterance_id == latest.utterance_id],
        parts=[
            (lens.label, step.part)
            for lens in told.lenses
            for step in lens.steps
            if step.utterance_id == latest.utterance_id
        ],
        links=[
            ReadingLink(
                lens=lens.label,
                meaning=link.meaning,
                utterance_id=other.utterance_id,
                session_label=other.session_label,
                occurred_at=other.occurred_at,
                text=other.text,
            )
            for lens in told.lenses
            for link in lens.links
            if link.to_utterance_id == latest.utterance_id
            and (other := lines[link.from_utterance_id])
        ],
        so_far=[p for p in told.points if p.utterance_id in here],
        wants=wants,
        recall=await asyncio.to_thread(_recall, before, said, told),
        events=[e for e in told.events if e.utterance_id in here],
        call=history.call_so_far(now, before, told),
        raised=history.raised(now, before, wants),
    )


def _recall(before: list[Evidence], said: list[Evidence], told: Story) -> Theme | None:
    """The matter of the newest line that has one, if earlier visits have it with a feeling."""
    known = {theme.key: theme for theme in history.themes(before, told)}
    names = history.names_in(before)
    for line in said[: -history.REACH - 2 : -1]:
        matches = [known[key] for key in history.about(line.text, names) if key in known]
        if matches:
            return max(matches, key=lambda theme: theme.visits)
    return None


def open_to(lines: list[Evidence], wants: list[Want]) -> list[Want]:
    """Wants whose line may be read now, oldest first. A hidden later line leaves the want open."""
    place = {line.utterance_id: at for at, line in enumerate(lines)}
    seen = [want for want in wants if want.utterance_id in place]
    for want in seen:
        if want.met_by not in place:
            want.met_by = None
    return sorted(seen, key=lambda want: place[want.utterance_id])


@router.put("/clients/{client_id}/moments/{utterance_id}", status_code=204, dependencies=[command])
async def name_moment(
    client_id: str, utterance_id: str, body: MomentBody, user: CurrentUser
) -> None:
    client = await client_for(user, client_id, "therapist")
    async with pool().acquire() as conn, conn.transaction():
        await _line(conn, client, utterance_id)
        await conn.execute(
            "INSERT INTO moments (org_id, client_id, user_id, utterance_id, title)"
            " VALUES ($1, $2, $3, $4, $5)"
            " ON CONFLICT (user_id, utterance_id) DO UPDATE SET title = excluded.title",
            *_owner(client, user, utterance_id),
            body.title,
        )


@router.delete(
    "/clients/{client_id}/moments/{utterance_id}", status_code=204, dependencies=[command]
)
async def unname_moment(client_id: str, utterance_id: str, user: CurrentUser) -> None:
    client = await client_for(user, client_id, "therapist")
    await pool().execute(
        "DELETE FROM moments WHERE user_id = $1 AND client_id = $2 AND utterance_id = $3",
        user.id,
        client["id"],
        utterance_id,
    )


@router.put("/clients/{client_id}/wants/{utterance_id}", status_code=204, dependencies=[command])
async def name_want(client_id: str, utterance_id: str, body: WantBody, user: CurrentUser) -> None:
    client = await client_for(user, client_id, "therapist")
    async with pool().acquire() as conn, conn.transaction():
        said = await _line(conn, client, utterance_id)
        if body.met_by:
            later = await _line(conn, client, body.met_by)
            if later.occurred_at <= said.occurred_at:
                raise ApiException(422, "invalid_request", "Choose a line that was said later.")
        await conn.execute(
            "INSERT INTO wants (org_id, client_id, user_id, utterance_id, title, met_by)"
            " VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (user_id, utterance_id)"
            " DO UPDATE SET title = excluded.title, met_by = excluded.met_by",
            *_owner(client, user, utterance_id),
            body.title,
            body.met_by,
        )


@router.delete("/clients/{client_id}/wants/{utterance_id}", status_code=204, dependencies=[command])
async def unname_want(client_id: str, utterance_id: str, user: CurrentUser) -> None:
    client = await client_for(user, client_id, "therapist")
    await pool().execute(
        "DELETE FROM wants WHERE user_id = $1 AND client_id = $2 AND utterance_id = $3",
        user.id,
        client["id"],
        utterance_id,
    )


@router.put("/clients/{client_id}/tones/{utterance_id}", status_code=204, dependencies=[command])
async def decide_tone(client_id: str, utterance_id: str, body: ToneBody, user: CurrentUser) -> None:
    client = await client_for(user, client_id, "therapist")
    if body.family not in FAMILIES:
        raise ApiException(422, "invalid_request", "That kind of feeling is not known.")
    async with pool().acquire() as conn, conn.transaction():
        line = await _line(conn, client, utterance_id)
        await conn.execute(
            "INSERT INTO tone_reviews"
            " (org_id, client_id, user_id, utterance_id, source_revision, family, accepted)"
            " VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (user_id, utterance_id) DO UPDATE SET"
            " source_revision = excluded.source_revision, family = excluded.family,"
            " accepted = excluded.accepted",
            *_owner(client, user, utterance_id),
            line.revision,
            body.family,
            body.accepted,
        )


def _owner(client: Any, user: AuthUser, utterance_id: str) -> tuple[str, str, str, str]:
    return client["org_id"], client["id"], user.id, utterance_id
