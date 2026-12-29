"""What a therapist can use from the visits so far: four questions, each answered by counting.

Is it moving? Which feelings keep coming back? What are they around? Which wants are still open?
And, in the person's own words, when did it feel good. The choice follows what helps in practice:
progress shown over time (routine outcome monitoring), the context of a feeling, agreed goals, and
what was agreed for the time between visits. Every answer is a count of visits with the lines behind
it. Things said close together are together in time: nothing here says that one caused the other.
"""

import re
from collections import Counter, defaultdict
from collections.abc import Mapping, Sequence

from app.models.contracts import (
    Before,
    Clock,
    ClockEvent,
    Evidence,
    InsightLine,
    KindSeen,
    Story,
    StoryPoint,
    Theme,
    VisitSeen,
    Want,
)
from app.pipeline.lexicon import DIRECTION, PEOPLE, TOPICS, stem, words

REACH = 2  # how many lines before a feeling still belong to it
THEMES, KINDS, GOOD, BEFORE = 7, 6, 3, 2
CLEAR = 2  # one visit more on one side than on the other is not yet a pattern
LAST_LINE_MS = 6000  # nothing after it says how long the last line took
SPAN = 4  # feelings on each side when a call's latest are compared with its first
RECENT = 3  # visits on each side when the latest are compared with those before

# Words for nobody in particular say nothing about what a feeling is around.
_VAGUE = set(
    "person people man men woman women guy girl boy group staff everyone everybody someone "
    "somebody anyone anybody nobody lead client customer relative kid kids baby child".split()
)
_PLACES = set(
    "interpreter caption captions sleep night money alarm dinner lunch kitchen presentation "
    "email phone letter".split()
)
_WORDS = {
    stem(word) for word in PEOPLE.union(_PLACES, *(strong for strong, _ in TOPICS.values()))
} - {stem(word) for word in _VAGUE}
_SAME = {"mom": "mother", "mum": "mother", "dad": "father", "co-worker": "colleague"}
_SAME |= {"coworker": "colleague", "supervisor": "manager", "boss": "manager"}
# A capital in the middle of a sentence is a name, unless it is one of these.
_NAME = re.compile(r"(?<=[a-z,] )[A-Z][a-z]{2,}\b")
_NOT_NAMES = set(
    "monday tuesday wednesday thursday friday saturday sunday january february march april may "
    "june july august september october november december deaf hearing english sign american "
    "christmas easter".split()
)
_REASON = re.compile(r"\b(?:because|after|(?<!like )when)\b(?!.*\bjust now\b)", re.I)


def _line(line: Evidence, point: StoryPoint, before: str | None = None) -> InsightLine:
    return InsightLine(
        utterance_id=line.utterance_id,
        session_id=line.session_id,
        occurred_at=line.occurred_at,
        text=line.text,
        before=before,
        feeling=point.value,
        direction=point.direction,
    )


def names_in(lines: Sequence[Evidence]) -> set[str]:
    """People and places the person names in more than one visit."""
    seen: dict[str, set[str]] = defaultdict(set)
    for line in lines:
        if line.speaker == "client":
            for name in _NAME.findall(line.text):
                seen[name].add(line.session_id)
    return {n for n, visits in seen.items() if len(visits) > 1 and n.lower() not in _NOT_NAMES}


def about(text: str, names: set[str]) -> dict[str, str]:
    """What a line is about: key -> how to write it."""
    found = {name.lower(): name for name in names if re.search(rf"\b{name}\b", text)}
    for word in words(text):
        plain = word.removesuffix("'s")
        plain = _SAME.get(plain, _SAME.get(plain.removesuffix("s"), plain))
        if stem(plain) in _WORDS:
            found.setdefault(stem(plain), "HR" if plain == "hr" else plain.capitalize())
    return found


def _felt(story: Story) -> dict[str, list[StoryPoint]]:
    """Feelings that were said, or that the therapist kept. An open guess never counts."""
    found: dict[str, list[StoryPoint]] = defaultdict(list)
    for point in story.points:
        if point.origin != "suggested":
            found[point.utterance_id].append(point)
    return found


def themes(lines: Sequence[Evidence], story: Story) -> list[Theme]:
    """`lines` of both people, oldest first. The most talked about first."""
    names, felt = names_in(lines), _felt(story)
    hard: dict[str, set[str]] = defaultdict(set)
    good: dict[str, set[str]] = defaultdict(set)
    labels: dict[str, Counter[str]] = defaultdict(Counter)
    for at, line in enumerate(lines):
        points = [p for p in felt.get(line.utterance_id, []) if p.direction]
        if line.speaker != "client" or not points:
            continue
        for key, label in _matter(lines, at, names).items():
            labels[key][label] += 1
            for point in points:
                (good if point.direction > 0 else hard)[key].add(line.session_id)
    found = [
        Theme(
            key=key,
            label=labels[key].most_common(1)[0][0],
            unpleasant=len(hard[key]),
            pleasant=len(good[key]),
            visits=len(hard[key] | good[key]),
        )
        for key in labels
        if len(hard[key] | good[key]) > 1
    ]
    return sorted(found, key=lambda t: (-t.visits, -t.unpleasant, t.label))


def _matter(lines: Sequence[Evidence], at: int, names: set[str]) -> dict[str, str]:
    """What the feeling on this line is about: what the line names itself, or else what the person
    named just before it. The nearest line decides, so that two matters are never mixed."""
    for near in reversed(lines[max(0, at - REACH) : at + 1]):
        if near.speaker == "client" and near.session_id == lines[at].session_id:
            if matters := about(near.text, names):
                return matters
    return {}


def clocks(lines: Sequence[Evidence], story: Story) -> list[Clock]:
    """Every visit as a clock. `lines` of both people, oldest first."""
    names, events = names_in(lines), {e.utterance_id: e for e in story.events}
    starts = {line.utterance_id: line.t_start_ms for line in lines}
    found: dict[str, Clock] = {}
    for at, line in enumerate(lines):
        after = lines[at + 1] if at + 1 < len(lines) else None
        same = after is not None and after.session_id == line.session_id
        end = after.t_start_ms if after and same else line.t_start_ms + LAST_LINE_MS
        clock = found.setdefault(
            line.session_id,
            Clock(
                session_id=line.session_id,
                date=line.occurred_at,
                from_ms=line.t_start_ms,
                to_ms=end,
                events=[],
            ),
        )
        clock.to_ms = max(clock.to_ms, end)
        if event := events.get(line.utterance_id):
            matters = _matter(lines, at, names)
            sides = {p.direction for p in event.feelings}
            clock.events.append(
                ClockEvent(
                    utterance_id=line.utterance_id,
                    title=": ".join(filter(None, (event.tag, event.title)))
                    or next(iter(matters.values()), "Not named"),
                    feeling=", ".join(p.value for p in event.feelings),
                    direction=sides.pop() if len(sides) == 1 else 0,
                    from_ms=starts[event.from_utterance_id],
                    to_ms=end,
                    themes=list(matters),
                )
            )
    return list(found.values())


def kinds(lines: Sequence[Evidence], story: Story) -> list[KindSeen]:
    """Kinds of feeling by the number of visits they came up in, not by how often in one.
    Between equals, the one said last comes first."""
    felt = _felt(story)
    seen: dict[str, tuple[StoryPoint, dict[str, InsightLine]]] = {}
    for line in lines:
        for point in felt.get(line.utterance_id, []):
            seen.setdefault(point.family, (point, {}))[1][line.session_id] = _line(line, point)
    found = [
        KindSeen(label=p.label, direction=p.direction, sessions=list(own), last=[*own.values()][-1])
        for p, own in seen.values()
        if p.direction and len(own) > 1
    ]
    found.sort(key=lambda k: k.last.occurred_at, reverse=True)
    return sorted(found, key=lambda k: -len(k.sessions))[:KINDS]


def good_times(lines: Sequence[Evidence], story: Story) -> list[InsightLine]:
    """Good feelings the person gave a reason for, or said right after something they did."""
    felt = _felt(story)
    did = {
        link.to_utterance_id: link.from_utterance_id
        for lens in story.lenses
        if lens.id == "areas"
        for link in lens.links
        if link.meaning.endswith("how it felt after")
    }
    texts = {line.utterance_id: line.text for line in lines}
    found = []
    for line in lines:
        points = felt.get(line.utterance_id, [])
        if not points or any(p.direction < 1 for p in points):
            continue
        if any(DIRECTION.get(word, 0) < 0 for word in words(line.text)):
            continue  # a mixed line is not simply a good time
        before = did.get(line.utterance_id)
        if before or _REASON.search(line.text):
            found.append(_line(line, points[0], texts[before] if before else None))
    return found[::-1]


def visits(
    lines: Sequence[Evidence], story: Story, checkins: Mapping[str, int | None]
) -> list[VisitSeen]:
    felt, title = _felt(story), {m.utterance_id: m.title for m in reversed(story.moments)}
    found: dict[str, VisitSeen] = {}
    for line in lines:
        if line.speaker != "client":
            continue
        visit = found.setdefault(
            line.session_id,
            VisitSeen(
                session_id=line.session_id,
                date=line.occurred_at,
                title="",
                checkin=checkins.get(line.session_id),
            ),
        )
        visit.title = visit.title or title.get(line.utterance_id, "")
        for point in felt.get(line.utterance_id, []):
            visit.pleasant += point.direction > 0
            visit.unpleasant += point.direction < 0
    return list(found.values())


# --- One sentence for each question. Only what the counts say. ---


def _times(count: int, total: int) -> str:
    return f"{count} of {total} visits"


def moving(seen: Sequence[VisitSeen]) -> str:
    size = min(RECENT, len(seen) // 2)
    if not size:
        return "One visit so far. A second one gives something to compare." if seen else ""
    before, latest = seen[-2 * size : -size], seen[-size:]
    was, now = sum(v.unpleasant for v in before), sum(v.unpleasant for v in latest)
    if abs(now - was) < CLEAR:
        start = "Unpleasant feelings are about as frequent as before"
    else:
        start = f"{'Fewer' if now < was else 'More'} unpleasant feelings lately"
    span = f"last {size} visits" if size > 1 else "last visit"
    earlier = f"the {size} before" if size > 1 else "the one before"
    return f"{start}: {now} in the {span}, {was} in {earlier}."


def returning(seen: Sequence[KindSeen], total: int) -> str:
    hard = next((k for k in seen if k.direction < 0), None)
    good = next((k for k in seen if k.direction > 0), None)
    said = []
    if hard:
        said.append(f"“{hard.label}” keeps coming back: {_times(len(hard.sessions), total)}.")
    if good:
        said.append(f"Of the pleasant ones, “{good.label}”: {_times(len(good.sessions), total)}.")
    return " ".join(said) or "No feeling has come up in more than one visit yet."


def around(found: Sequence[Theme]) -> str:
    hard = max(found, key=lambda t: (t.unpleasant - t.pleasant, t.unpleasant), default=None)
    good = max(found, key=lambda t: (t.pleasant - t.unpleasant, t.pleasant), default=None)
    said = []
    if hard and hard.unpleasant - hard.pleasant >= CLEAR:
        said.append(f"{hard.label} came up mostly with unpleasant feelings.")
    if good and good.pleasant - good.unpleasant >= CLEAR:
        said.append(f"{good.label} came up mostly with pleasant ones.")
    if found and not said:
        return "Each of these came up with pleasant and unpleasant feelings about equally."
    return " ".join(said) or "Nothing has come up with a feeling in more than one visit yet."


# --- A call that is still going. ---


def came_up_before(
    now: Sequence[Evidence], before: Sequence[Evidence], story: Story
) -> dict[str, list[Before]]:
    """For each event of this call, the same person, place or matter in earlier visits. One for
    each visit, the newest first. The same matter twice says nothing about why."""
    lines = [*before, *now]
    here, names = {line.session_id for line in now}, names_in(lines)
    seen = clocks(lines, story)
    earlier = [clock for clock in reversed(seen) if clock.session_id not in here]
    place = {line.utterance_id: at for at, line in enumerate(lines)}
    found: dict[str, list[Before]] = {}
    for event in (e for clock in seen if clock.session_id in here for e in clock.events):
        labels = _matter(lines, place[event.utterance_id], names)
        matches = [
            next(((e, key) for e in clock.events[::-1] for key in e.themes if key in labels), None)
            for clock in earlier
        ]
        if links := [
            Before(
                label=labels[match[1]],
                date=clock.date,
                title=match[0].title,
                feeling=match[0].feeling,
                direction=match[0].direction,
            )
            for clock, match in zip(earlier, matches, strict=True)
            if match
        ]:
            found[event.utterance_id] = links[:BEFORE]
    return found


def moving_now(directions: Sequence[int]) -> str:
    """The latest feelings of a call against its first ones. Never how strong they are."""
    total, size = len(directions), min(SPAN, len(directions) // 2)
    if not total:
        return ""
    if size < CLEAR:
        return "Too early to see a direction."
    first = sum(d < 0 for d in directions[:size])
    last = sum(d < 0 for d in directions[-size:])
    if abs(last - first) >= CLEAR:
        way = "more pleasant" if last < first else "more unpleasant"
        return (
            f"Turning {way}: {last} of the last {size} feelings were unpleasant, "
            f"{first} of the first {size}."
        )
    hard = sum(d < 0 for d in directions)
    if abs(2 * hard - total) < CLEAR:
        return "Pleasant and unpleasant feelings about equally so far."
    side, count = ("unpleasant", hard) if 2 * hard > total else ("pleasant", total - hard)
    return f"Mostly {side} so far: {count} of {total} feelings."


def raised(
    now: Sequence[Evidence], before: Sequence[Evidence], wants: Sequence[Want]
) -> dict[str, str]:
    """Open wants whose person, place or matter the signer has named in this call."""
    names, texts = names_in([*before, *now]), {line.utterance_id: line.text for line in before}
    today: dict[str, str] = {}
    for line in now:
        if line.speaker == "client":
            today |= about(line.text, names)
    found = {}
    for want in wants:
        matters = about(f"{want.title}. {texts.get(want.utterance_id, '')}", names)
        if shared := [today[key] for key in matters if key in today]:
            found[want.utterance_id] = shared[0]
    return found
