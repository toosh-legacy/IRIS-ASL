"""Answers a therapist's question about one patient by finding what is on record.

It is a search with a sentence in front, not a model: every answer lists the exact lines, records
or meetings it rests on, and it never explains, assesses or advises.
"""

import re
import unicodedata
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
from app.pipeline.feelings import Feeling, find_feelings
from app.pipeline.lexicon import topic_of, words
from app.pipeline.retrieve import Record, load_evidence, rank, retrieve, with_closeness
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
# Only questions with one of these shapes are answered without a refusal in front. A word list of
# judgements alone misses most phrasings; here an unknown one errs towards "I can't assess".
_WHO = r"(NAME|he|she|they|we|i|you|the patient|the client|my patient|my client)"
_MOD = (
    r"((me|us|my|our|the|a|any|all|every|his|her|their|NAME's|published|personal|shared|private"
    r"|newest|latest|last|next|previous|upcoming|first|team) )*"
)
_THING = (
    r"(meeting|session|appointment|call|record|document|note|plan|exercise|prescription|line)s?"
)
# A subject to search for, never a second clause.
_TAIL = (
    r"(?!.*\b(is|are|was|were|am|be|do|does|did|has|have|had|what|who|why|how|if|whether|that"
    r"|which|when)\b)\S+( \S+){0,6}"
)
_ABOUT = rf"( (about|on|of|in|at|during|from|with|to|since|before|after) {_TAIL})?"
_SAY = r"(say|said|sign|signed|mention|mentioned|talk|talked|report|reported|describe|described)"
_TELL = r"(tell|told) (me|us)"
_FEEL = r"(feel|felt)"
_ASK = rf"(what|when|where|who|how often|how many times|(in )?which {_THING})( else)?"
_HAS = r"(did|has|have|had)"
LOOKUPS = (
    rf"(show|find|list|search|look for|look up|open|give) {_MOD}{_THING}{_ABOUT}",
    rf"{_ASK} {_HAS} {_WHO}( ever)? ({_SAY}|{_TELL}|{_FEEL}( FEELING)?){_ABOUT}",
    rf"{_ASK} {_HAS} {_WHO}( ever)? {_FEEL} FEELING about",
    rf"{_ASK} {_HAS} {_WHO}( ever)? {_SAY} FEELING",
    rf"what (was|has been) {_SAY}{_ABOUT}",
    r"when (did|do) (we|i) (last |next )?(meet|talk)( last| next)?",
    rf"{_ASK} {_HAS} {_WHO}( ever)? (mention|mentioned) {_TAIL}",
    rf"how (did|has) {_WHO} {_FEEL}{_ABOUT}",
    rf"{_HAS} {_WHO}( ever)? ({_SAY}|{_TELL}|{_FEEL} FEELING)( (anything|something))?{_ABOUT}",
    rf"{_HAS} {_WHO}( ever)? (mention|mentioned|describe|described) {_TAIL}",
    rf"(when|where) (was|were) {_WHO} FEELING{_ABOUT}",
    rf"(when|where|what) (is|was|are|were) {_MOD}{_THING}",
    rf"(which|what|how many|are there|is there) {_MOD}{_THING}"
    rf"( (are|is) there| (do|did) (i|we) (have|write|publish|share))?{_ABOUT}",
)
BARE = re.compile(  # search words on their own
    r"(?!(is|are|was|were|am|do|does|has|have|why|how|what|who|when|where|which|show|find|list"
    r"|search|look|open|give)\b)([^\W\d_]|['-])+( (([^\W\d_]|['-])+|\d+)){0,2}"
)
JUDGEMENT = re.compile(
    r"\b((diagnos|depress|disorder|bipolar|trauma|autis|schizo|psych|suicid|symptom|addict|abus"
    r"|danger|risk|harm|hurt|assess|evaluat|interpret|analy[sz]|summar|explain|recommend|suggest"
    r"|advi[cs]|improv|recover|relaps|worse|progress|sever|serious|treat|therap|medic|dos(e|age)"
    r"|caus|predict|prov(e|ing)|pattern|trend|blam"
    r"|alarm|concern|urgen|critical|crisis|emergenc|lying|honest|compar|mental|burn ?out)\w*"
    r"|ptsd|adhd|ocd|anxiety|ill|sick|insane|crazy|safe|unsafe|stable|unstable|scale|normal|healthy|okay|ok|fine"
    r"|wrong|better|best|fit|ready|why|because|reasons?|means?|meant|makes?|made|signs? (of|that)"
    r"|evidence (of|that)|think|thinks|thoughts?|opinion|view|take|rate|score|odds|likely|probably"
    r"|should|would|could|can|will|might|may|must|ought|needs?|help|helps|increase|reduce|stop"
    r"|(and|or|but) (is|was|are|do|does|has|how))\b"
)
POLITE = re.compile(
    r"^((please|hi|hello|hey|ok|and|so)\b[ ,]*|(can|could|would|will) you (please )?)+"
)
REFUSAL = "I can't assess, explain or advise."
# Finding nothing must not read as "no, they are not".
NOTHING = "Finding nothing does not mean there is nothing."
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


def _feeling(word: str) -> list[Feeling]:
    return [f for f in find_feelings(f"I felt {word}.") if f.verdict == "client"]


def is_lookup(question: str, name: str) -> bool:
    """Whether every sentence only asks what is on record. `name` is the patient's: bare words
    that include it read as a statement about them."""
    asked = unicodedata.normalize("NFKC", question).replace("’", "'").lower()
    asked = re.sub(r"[ \t\"“”]+", " ", asked)
    names = {name.lower(), *name.lower().split()}
    any_name = "|".join(map(re.escape, sorted(names, key=len, reverse=True)))

    def lookup(sentence: str) -> bool:
        if JUDGEMENT.search(sentence) or len(sentence.split()) > 20:
            return False
        if "?" not in asked and not names & set(sentence.split()) and BARE.fullmatch(sentence):
            return True
        # One stated feeling, such as "worried", stands in the pattern as FEELING.
        shapes = [sentence]
        for word in set(sentence.split()):
            if _feeling(word):
                shapes.append(re.sub(rf"(?<!\S){re.escape(word)}(?!\S)", "FEELING", sentence))
        patterns = [p.replace("NAME", f"(?:{any_name})") for p in LOOKUPS]
        return any(re.fullmatch(p, shape) for p in patterns for shape in shapes)

    sentences = [POLITE.sub("", s.strip()) for s in re.split(r"[.?!;:,\n]+", asked) if s.strip()]
    return bool(sentences) and all(map(lookup, sentences))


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
    if not is_lookup(question, client["display_name"]):
        found.text = f"{REFUSAL} {found.text}"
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
        # A feeling nobody stated must not be answered with the ones they did.
        named |= {f.label.lower() for word in asked - FEELING for f in _feeling(word)}
        hits = [
            e
            for e, values in felt
            if values and (not named or values & named) and (topic is None or e.topic == topic)
        ]
        about = f" about {topic.lower()}" if topic else ""
        if not hits:
            return AskAnswer(text=f"No approved line states that feeling{about}. {NOTHING}")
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
    more = ""
    if topic:
        # A question about a topic gets every line on it, not only the ones that share its words.
        shown = {line.utterance_id for line in lines}
        same = [e for e in reversed(own) if e.topic == topic and e.utterance_id not in shown]
        room = LIMIT - len(lines)
        lines += [_line(e, f"Same topic: {topic}.") for e in same[:room]]
        if len(same) > room:
            more = f" {_count(len(same) - room, 'more line')} on this topic not shown."
    by_id = {r.id: r for r in records}
    notes = [
        by_id[m.record.id]
        for m in rank(
            text,
            None,
            await with_closeness(
                text, [Record(r.id, f"{r.title}. {r.body}", None, r.created_at) for r in records]
            ),
            search=True,
        )[:3]
    ]
    if not lines and not notes:
        return AskAnswer(
            text=f"I found nothing on that in {name}'s approved lines or your records. {NOTHING}"
            f" Try a word {name} used, such as a place or an event."
        )
    parts = [_count(len(lines), "approved line")] if lines else []
    parts += [_count(len(notes), "record")] if notes else []
    return AskAnswer(text=f"I found {' and '.join(parts)}.{more}", lines=lines, records=notes)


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
