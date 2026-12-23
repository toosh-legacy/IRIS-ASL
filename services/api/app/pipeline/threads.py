"""How the feelings one person stated connect from meeting to meeting.

Two facts and nothing more. A family gathers stated feelings of the same kind, so that "left out" in
March and "ignored" in May are seen together. A link joins two lines from different meetings that
are about the same matter, where the feeling came back or turned around. Both only arrange words the
person said and approved: no link says why, and none is a score.
"""

from collections.abc import Sequence
from dataclasses import replace
from typing import Literal

from app.models.contracts import Evidence, FeelingFamily, FeelingLink, FeelingMention, Threads
from app.pipeline.extract import client_feelings
from app.pipeline.families import FAMILIES, family_of
from app.pipeline.lexicon import concepts
from app.pipeline.retrieve import CLOSE, Record, rank
from app.providers import meaning

MAX_LINES = 300  # newest lines that state a feeling; the pairwise pass is quadratic
NEAR = 0.38  # how close in meaning two lines must be when they share a topic but no word
THIN = 2  # with fewer ideas than this besides the feeling, a line does not say what it is about


def _families(line: Evidence) -> list[tuple[str, str]]:
    """(family, feeling) for each feeling the line states."""
    found = [(family_of(i.value), i.value) for i in client_feelings(line.items)]
    return list(dict.fromkeys((family, value) for family, value in found if family))


def _before(evidence: Sequence[Evidence]) -> dict[str, Evidence]:
    """For lines like "I felt lost for most of it": the line just before, which says what of."""
    found = {}
    last: dict[str, Evidence] = {}
    for line in evidence:
        previous = last.get(line.session_id)
        last[line.session_id] = line
        felt = {k for i in client_feelings(line.items) for k in concepts(i.value)}
        if previous and line.topic is None and len(concepts(line.text).keys() - felt) < THIN:
            found[line.utterance_id] = previous
    return found


def thread(evidence: Sequence[Evidence], dismissed: set[tuple[str, str]]) -> Threads:
    """`evidence` is the client's own lines, oldest first. Runs the model: call from a thread."""
    before = _before(evidence)
    lines = [e for e in evidence if _families(e)]
    families = []
    for key, (label, direction, _) in FAMILIES.items():
        mentions = [
            FeelingMention(utterance_id=e.utterance_id, session_id=e.session_id, value=value)
            for e in lines
            for family, value in _families(e)
            if family == key
        ]
        if mentions:
            families.append(
                FeelingFamily(id=key, label=label, direction=direction, mentions=mentions)
            )
    families.sort(key=lambda f: (-len({m.session_id for m in f.mentions}), -len(f.mentions)))

    lines = lines[-MAX_LINES:]
    records = []
    for e in lines:
        about = before.get(e.utterance_id)
        text = f"{about.text} {e.text}" if about else e.text
        topic = e.topic or (about.topic if about else None)
        records.append(Record(e.utterance_id, text, topic, e.occurred_at))
    found = meaning.vectors([r.text for r in records])
    near = None if found is None else (found @ found.T).tolist()
    links = []
    for i, line in enumerate(lines):
        own = _families(line)
        earlier = {
            e.utterance_id: (e, replace(r, closeness=near[i][j] if near else None))
            for j, (e, r) in enumerate(zip(lines[:i], records, strict=False))
            if e.session_id != line.session_id
            and (line.utterance_id, e.utterance_id) not in dismissed
        }
        kinds = set()
        for match in rank(records[i].text, records[i].topic, [r for _, r in earlier.values()]):
            close = match.record.closeness
            if close is not None and (match.score < CLOSE or (close < NEAR and not match.terms)):
                continue  # a shared topic alone does not make it the same matter
            past = earlier[match.record.id][0]
            pair = _compare(_families(past), own)
            if pair is None or pair[0] in kinds:
                continue  # the closest line of each kind is enough
            kind, then, now = pair
            kinds.add(kind)
            links.append(
                FeelingLink(
                    kind=kind,
                    from_utterance_id=past.utterance_id,
                    to_utterance_id=line.utterance_id,
                    from_value=then,
                    to_value=now,
                    from_about_id=_id(before.get(past.utterance_id)),
                    to_about_id=_id(before.get(line.utterance_id)),
                    topic=match.record.topic if match.same_topic else None,
                    shared=match.terms,
                )
            )
    links.reverse()  # newest first
    return Threads(families=families, links=links, by_meaning=near is not None)


def _id(line: Evidence | None) -> str | None:
    return line.utterance_id if line else None


def _compare(
    then: list[tuple[str, str]], now: list[tuple[str, str]]
) -> tuple[Literal["changed", "returned"], str, str] | None:
    for a, earlier in then:
        for b, later in now:
            if FAMILIES[a][1] * FAMILIES[b][1] < 0:
                return "changed", earlier, later
    for a, earlier in then:
        for b, later in now:
            if a == b:
                return "returned", earlier, later
    return None
