"""Answers a therapist's question about one patient by finding what is on record.

It is a search with a sentence in front, not a model: every answer lists the exact lines, records
or meetings it rests on, and it never explains, assesses or advises.
"""

import re
from collections import Counter
from collections.abc import Sequence
from typing import Any

from app.models.contracts import (
    AskAnswer,
    Evidence,
    Meeting,
    PatientRecord,
    RelatedFeeling,
    RelatedRecord,
)
from app.pipeline.extract import client_feelings
from app.pipeline.lexicon import topic_of, words
from app.pipeline.retrieve import Record, load_evidence, rank, retrieve
from app.security import AuthUser

LIMIT = 5
FEELING = set("feel feels feeling feelings felt emotion emotions emotional mood".split())
MEETING = set("meet meeting meetings session sessions appointment appointments call calls".split())
RECORD = {
    "prescription": ("prescription", "prescriptions", "prescribed"),
    "plan": ("plan", "plans", "exercise", "exercises"),
    "meeting_note": ("note", "notes"),
}
ANY_RECORD = {"record", "records", "published", "personal", "document", "documents"}
JUDGEMENT = set(
    "diagnose diagnosis diagnosed disorder depressed depression anxiety suicidal risk danger "
    "dangerous should why recommend treat treatment improving worse better severe".split()
)
# Words of the question itself, which nobody would have signed about.
FILLER = set(
    "say says said tell told mention mentions mentioned talk talks talked discuss discussed show "
    "find search look anything something everything patient client please ever often many much "
    "list give about what when where who how did does do has have had is are was were the a an "
    "any all me my i we our us they them their he him his she her".split()
)


def _line(e: Evidence, reason: str) -> RelatedRecord:
    return RelatedRecord(
        utterance_id=e.utterance_id,
        session_id=e.session_id,
        session_label=e.session_label,
        occurred_at=e.occurred_at,
        t_start_ms=e.t_start_ms,
        quote=e.text,
        topic=e.topic,
        reason=reason,
        feelings=[
            RelatedFeeling(value=i.value, time_context=i.time_context, source_span=i.source_span)
            for i in client_feelings(e.items)
        ],
    )


def _count(n: int, one: str) -> str:
    return f"{n} {one}{'' if n == 1 else 's'}"


async def answer(
    conn: Any,
    *,
    client: Any,
    question: str,
    user: AuthUser,
    records: Sequence[PatientRecord],
    meetings: Sequence[Meeting],
) -> AskAnswer:
    asked = set(words(question))
    name = client["display_name"].split()[0]
    found = await _find(conn, client, name, question, asked, user, records, meetings)
    if asked & JUDGEMENT:
        found.text = f"I can't assess, explain or advise. {found.text}"
    return found


async def _find(
    conn: Any,
    client: Any,
    name: str,
    question: str,
    asked: set[str],
    user: AuthUser,
    records: Sequence[PatientRecord],
    meetings: Sequence[Meeting],
) -> AskAnswer:
    if asked & MEETING and asked & {"next", "upcoming", "last", "previous", "latest"}:
        return _meeting_answer(asked, meetings)

    kinds = [kind for kind, names in RECORD.items() if asked & set(names)]
    if kinds or asked & ANY_RECORD:
        return _record_answer(asked, kinds, records)

    own = [
        e
        for e in await load_evidence(conn, org_id=client["org_id"], client_id=client["id"])
        if e.speaker == "client"
    ]
    topic = topic_of(question)
    felt = [(e, {i.value.lower() for i in client_feelings(e.items)}) for e in own]
    named = {value for _, values in felt for value in values if value in asked}
    if named or asked & FEELING:
        hits = [
            e
            for e, values in felt
            if values and (not named or values & named) and (topic is None or e.topic == topic)
        ]
        about = f" about {topic.lower()}" if topic else ""
        if not hits:
            return AskAnswer(text=f"No approved line states that feeling{about}.")
        counts = Counter(i.value for e in hits for i in client_feelings(e.items))
        told = ", ".join(f"{value} ({n})" for value, n in counts.most_common())
        return AskAnswer(
            text=f"{name} stated a feeling in {_count(len(hits), 'approved line')}{about}: {told}.",
            lines=[_line(e, "States a feeling.") for e in reversed(hits)][:LIMIT],
        )

    skip = FILLER | set(words(client["display_name"]))
    # Anything the filler list empties is searched as it was asked.
    text = " ".join(w for w in re.findall(r"[\w'’-]+", question) if w.lower() not in skip)
    text = text or question
    lines = (
        await retrieve(
            conn,
            org_id=client["org_id"],
            client_id=client["id"],
            exclude_session_id=None,
            exclude_utterance_id=None,
            text=text,
            topic=None,
            user_id=user.id,
            limit=LIMIT,
        )
    ).results
    if not lines and topic:
        same = [e for e in reversed(own) if e.topic == topic]
        lines = [_line(e, f"Same topic: {topic}.") for e in same[:LIMIT]]
    by_id = {r.id: r for r in records}
    notes = [
        by_id[m.record.id]
        for m in rank(
            text, None, [Record(r.id, f"{r.title}. {r.body}", None, r.created_at) for r in records]
        )[:3]
    ]
    if not lines and not notes:
        return AskAnswer(
            text=f"I found nothing on that in {name}'s approved lines or your records."
            f" Try a word {name} used, such as a place or an event."
        )
    parts = [_count(len(lines), "approved line")] if lines else []
    parts += [_count(len(notes), "record")] if notes else []
    return AskAnswer(text=f"I found {' and '.join(parts)}.", lines=lines, records=notes)


def _meeting_answer(asked: set[str], meetings: Sequence[Meeting]) -> AskAnswer:
    if asked & {"next", "upcoming"}:
        ahead = [m for m in meetings if m.status in ("open", "upcoming")]
        if not ahead:
            return AskAnswer(text="No meeting is planned.")
        return AskAnswer(text="This is the next meeting.", meetings=ahead[:1])
    past = [m for m in meetings if m.status == "ended"]
    if not past:
        return AskAnswer(text="There is no earlier meeting.")
    return AskAnswer(text="This was the last meeting.", meetings=past[-1:])


def _record_answer(
    asked: set[str], kinds: Sequence[str], records: Sequence[PatientRecord]
) -> AskAnswer:
    hits = [r for r in records if not kinds or r.kind in kinds]
    state = ""
    if "published" in asked:
        hits, state = [r for r in hits if r.published_at], "published "
    elif "personal" in asked:
        hits, state = [r for r in hits if not r.published_at], "personal "
    if not hits:
        return AskAnswer(text=f"There are no {state}records like that.")
    more = f" Here are the newest {LIMIT}." if len(hits) > LIMIT else ""
    return AskAnswer(
        text=f"I found {len(hits)} {state}record{'' if len(hits) == 1 else 's'}.{more}",
        records=hits[:LIMIT],
    )
