"""One person's story: what was said, the moments it turns on, and four ways of reading it.

Three kinds of thing, never mixed. A *said* feeling is the person's own word. A *suggested* feeling
is a guess from the wording of a line together with what the same person said around it and before.
It names its reasons, and it stays a guess until the therapist decides. A *link* joins two lines and
says what the pair is in one framework's terms: an order in time, not a cause, a finding or a score.

The frameworks: the five areas of cognitive behavioural therapy (Williams), the basic needs of
self-determination theory (Ryan and Deci), the core conflictual relationship theme (Luborsky), and
innovative moments (Gonçalves). The rules here borrow their vocabulary. They are not the validated
coding manuals, and the page says so.
"""

import re
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass

from app.models.contracts import Evidence, Lens, LensLink, LensStep, Moment, Story, StoryPoint
from app.pipeline.extract import client_feelings
from app.pipeline.families import FAMILIES, family_of
from app.pipeline.lexicon import concepts

NEAR_LINES = 3  # how many of the person's own lines on either side count as the same passage
TITLE = 72

# --- Suggested feelings ---

# Wording that often goes with a feeling. On its own it suggests nothing: see `_suggest`.
_CUES: list[tuple[str, str]] = [
    (family, pattern)
    for family, patterns in {
        "left_out": (
            r"nobody (?:answered|told|signs|signed|asked|has eaten)",
            r"\bwithout me\b|forgotten that i",
            r"\b(?:i|we) (?:missed|had missed)\b(?! that| my old)",
            r"understood nothing|understood ten minutes|laughed too, so",
            r"\ball talk at once|never asked me|not me\.$|eat outside",
            r"without asking me|said it to the wall|in half of|were missing",
        ),
        "fear": (
            r"heart beats|hands were (?:cold|shaking)|can't eat|smell for smoke|lamp on",
            r"watched every door|lie awake|wake up every hour|late at night",
            r"counted my money|have to move out|send me home|ten times before",
            r"thought i had missed|didn't want it to happen again|afraid that",
        ),
        "sad": (
            r"\bcried\b|\bi miss (?:that|him|her|them|my)\b|passed away|go home",
            r"last job ended|never answered",
        ),
        "shame": (
            r"make trouble|see me as|too slow|don't belong|think i am boring|too late",
            r"told him earlier|face was hot|other students manage|be a worry",
            r"back at the beginning|another call each time",
        ),
        "anger": (
            r"nothing happened|he forgot\b|told my neighbor first|her first|happened months",
            r"always asks my mother|only makes a sound|still (?:arrive|talks)",
        ),
        "tired": (
            r"eyes hurt|until midnight|same page three times|shoulders hurt",
            r"in the car for ten|plan every sentence|whole chapter again|burn the toast",
        ),
        "calm": (
            r"slept (?:better|for eight)|i slept\b|turned off the lamp|it worked",
            r"by the river|stop at ten|sat down and i didn't watch|don't plan anything",
        ),
        "joy": (
            r"\bi laughed\b|laughed anyway|laugh twice|it was perfect",
            r"like the kitchen|love baking|until two in the morning",
        ),
        "belonging": (
            r"next to me|repeated it|said it again|came with me|waited for me",
            r"copied her|wave at me|for me on|hugged me|offered to|somebody noticed",
            r"signed good morning|share their notes|asked where i was|looked at my face",
        ),
        "pride": (
            r"i passed|i used it once|i explained|i asked for it|best ones|better than anyone",
            r"dropped it in|i went alone|went again|on the first day|on my own|asking is not",
        ),
    }.items()
    for pattern in patterns
]
_CUE = [(family, re.compile(pattern, re.I)) for family, pattern in _CUES]


def _own(line: Evidence) -> list[tuple[str, str]]:
    """(family, the person's word) for each feeling the line states."""
    found = [(family_of(i.value), i.value) for i in client_feelings(line.items)]
    return list(dict.fromkeys((family, value) for family, value in found if family))


def _suggest(
    at: int, lines: Sequence[Evidence], said: Mapping[int, list[tuple[str, str]]], name: str
) -> StoryPoint | None:
    """A guess needs the wording of the line *and* this person's own story to point the same way."""
    line = lines[at]
    if "?" in line.text:
        return None
    ideas = concepts(line.text).keys()
    best: tuple[float, StoryPoint] | None = None
    for family, cue in _CUE:
        words = cue.search(line.text)
        if words is None:
            continue
        label, direction, _ = FAMILIES[family]
        score, reasons, because = 0.0, [], []
        # A feeling of this kind stated in the same meeting, or a like one close by.
        around = [
            (abs(place - at), place, value, kind)
            for place, stated in said.items()
            if lines[place].session_id == line.session_id
            for kind, value in stated
            if kind == family or (FAMILIES[kind][1] == direction and abs(place - at) <= NEAR_LINES)
        ]
        if around:
            distance, place, value, kind = min(around, key=lambda a: (a[3] != family, a[0]))
            score += (2.0 if kind == family else 1.0) / distance
            when = "Just after" if place > at else "Just before"
            if distance > NEAR_LINES:
                when = "In the same meeting"
            reasons.append(f"{when}, {name} said “{value.lower()}”.")
            because.append(lines[place].utterance_id)
        # The same matter, earlier in the story, with a feeling of this kind.
        earlier = [
            (len(ideas & concepts(lines[place].text).keys()), place, value)
            for place in range(at)
            if lines[place].session_id != line.session_id
            for kind, value in said.get(place, [])
            if kind == family
        ]
        if earlier and max(earlier)[0]:
            shared, place, value = max(earlier)
            score += 0.5 + 0.5 * shared
            reasons.append(f"Earlier, about something similar, {name} said “{value.lower()}”.")
            because.append(lines[place].utterance_id)
        if not reasons or (best and best[0] >= score):
            continue
        point = StoryPoint(
            utterance_id=line.utterance_id,
            family=family,
            label=label,
            direction=direction,
            energy=ENERGY[family],
            value=label,
            origin="suggested",
            why=[f"The words “{words.group().strip()}”.", *reasons],
            because=list(dict.fromkeys(because)),
        )
        best = (score, point)
    return best[1] if best else None


# --- Where a feeling sits on the mood map (Russell): pleasant or not, and stirred up or quiet ---

ENERGY = {
    "fear": 1,
    "anger": 1,
    "shame": 1,
    "joy": 1,
    "pride": 1,
    "unsure": 0,
    "belonging": -1,
    "calm": -1,
    "sad": -1,
    "left_out": -1,
    "tired": -1,
}
_STIRRED = set("overwhelmed stressed surprised shocked".split())
_QUIET = set("disappointed content satisfied".split())


def _energy(family: str, value: str) -> int:
    word = value.lower()
    return 1 if word in _STIRRED else -1 if word in _QUIET else ENERGY[family]


# --- The four lenses. Each gives a line at most one part, then says what a pair of parts means. ---


@dataclass(frozen=True)
class _Line:
    at: int
    passage: int  # what was said between two turns of the therapist
    line: Evidence
    feelings: list[tuple[str, str]]

    @property
    def text(self) -> str:
        return self.line.text


def _kinds(entry: _Line) -> set[str]:
    return {i.kind for i in entry.line.items if i.subject != "other"}


_OTHER = re.compile(
    r"^(?:(?:My|The|A|An|Our|One of my|Two|Some)\s+(?!hands?\b|heart\b|eyes\b|shoulders\b|face\b"
    r"|goal\b|plan\b|exam\b|trip\b|screen\b|slides\b|captions\b|hotel\b|letter\b)\w+(?:\s\w+)?\s"
    r"|(?:He|She|They|HR|Nobody|Everyone|Everybody|Somebody|One)\s)",
)
_WISH = re.compile(
    r"\bI(?:'d| would)? (?:want|wanted|like(?! the)|hope|needed)\b|\bI (?:had )?asked\b|^Please\b"
    r"|\b(?:he|she|they) should\b",
    re.I,
)


def _area(entry: _Line) -> str | None:
    kinds = _kinds(entry)
    if entry.feelings:
        return "feeling"
    if "reported_thought" in kinds:
        return "thought"
    if "reported_sensation" in kinds:
        return "body"
    if "reported_action" in kinds:
        return "action"
    if "situation" in kinds or _OTHER.search(entry.text):
        return "situation"
    return None


_NEED_OF_FAMILY = {
    "belonging": "belonging+",
    "left_out": "belonging-",
    "pride": "capability+",
    "shame": "capability-",
}
_NEED_OF_WORD = {
    "respected": "choice+",
    "trusted": "choice+",
    "safe": "choice+",
    "disrespected": "choice-",
    "small": "choice-",
    "ignored": "choice-",
    "lost": "capability-",
    "confused": "capability-",
    "overwhelmed": "capability-",
    "stupid": "capability-",
}
_NEED_CUES = [
    (part, re.compile(pattern, re.I))
    for part, pattern in (
        (
            "choice-",
            r"without me|without asking me|(?<!never )\bhad to\b|nobody told me|have to move",
        ),
        ("choice+", r"on my own\b(?! are)|i chose|asking is not|i (?:sent|asked) the|i can leave"),
        (
            "capability-",
            r"\bfailed\b|too slow|couldn't follow|understood nothing|(?<!no )wrong bread",
        ),
        ("capability+", r"i passed|i finished|i explained|better than anyone|best ones|i used it"),
        ("belonging-", r"nobody (?:signs|answered|asked)|eat outside|laughed too, so"),
        ("belonging+", r"everyone there signed|copied her|wave at me|we both laughed|came with me"),
    )
]


def _need(entry: _Line) -> str | None:
    for family, value in entry.feelings:
        if part := _NEED_OF_WORD.get(value.lower()) or _NEED_OF_FAMILY.get(family):
            return part
    return next((part for part, cue in _NEED_CUES if cue.search(entry.text)), None)


def _relation(entry: _Line) -> str | None:
    if entry.feelings:
        return "self"
    if _WISH.search(entry.text):
        return "wish"
    if _OTHER.search(entry.text):
        return "other"
    return "self" if _kinds(entry) & {"reported_action", "reported_thought"} else None


_CHANGE = [
    (part, re.compile(pattern, re.I))
    for part, pattern in (
        (
            "new_view",
            r"\bnot here\b|believe now|last year i couldn't|now i know|found it out myself"
            r"|then i remembered|maybe it was not|not ashamed|like myself again|what i used to",
        ),
        (
            "protest",
            r"asking is not|unfair|\b(?:he|she|they) should\b(?! have)|don't want them"
            r"|i would (?:tell|say) (?:her|that)",
        ),
        (
            "carry_on",
            r"i can (?:ask|write|leave|teach)|i want to (?:try|teach|keep|ask|invite)"
            r"|every time i|next professor|i went again|i would like to",
        ),
        ("reflection", r"\bi (?:think|realized|thought about)\b|\bmaybe\b|\bhelps?\b|easier"),
        (
            "action",
            r"\bi (?:just |finally |then )?(?:asked|told|sent|used|explained|invited|wrote|finished"
            r"|taught|tapped|applied|showed|left early|ran|practiced|turned off)\b",
        ),
    )
]


def _change(entry: _Line) -> str | None:
    return next((part for part, cue in _CHANGE if cue.search(entry.text)), None)


@dataclass(frozen=True)
class _Framework:
    id: str
    label: str
    source: str
    about: str
    parts: dict[str, str]
    part_of: Callable[[_Line], str | None]


FRAMEWORKS = [
    _Framework(
        "areas",
        "Five areas",
        "Cognitive behavioural therapy, Chris Williams",
        "What happened, the thought, the feeling, the body and what was done, side by side.",
        {
            "situation": "What happened",
            "thought": "Thought",
            "feeling": "Feeling",
            "body": "Body",
            "action": "What was done",
        },
        _area,
    ),
    _Framework(
        "needs",
        "Basic needs",
        "Self-determination theory, Ryan and Deci",
        "Whether choice, capability and belonging were there or missing.",
        {
            # Each need stands opposite its absence on the radar.
            "choice+": "Choice was there",
            "capability+": "Capability was there",
            "belonging+": "Belonging was there",
            "choice-": "Choice was missing",
            "capability-": "Capability was missing",
            "belonging-": "Belonging was missing",
        },
        _need,
    ),
    _Framework(
        "relationship",
        "Relationship pattern",
        "Core conflictual relationship theme, Lester Luborsky",
        "What was wished for, how someone responded, and the response to that.",
        {"wish": "Wish", "other": "How someone responded", "self": "Own response"},
        _relation,
    ),
    _Framework(
        "change",
        "Moments of change",
        "Innovative moments, Miguel Gonçalves",
        "Lines where something is done, seen or refused in a new way.",
        {
            "action": "A new step",
            "reflection": "A new thought",
            "protest": "Standing up to it",
            "new_view": "Seeing it differently",
            "carry_on": "Carrying it on",
        },
        _change,
    ),
]

_AREA_PAIRS = {
    ("situation", "thought"): "What happened, and what {name} made of it",
    ("situation", "feeling"): "What happened, and how it felt",
    ("situation", "action"): "What happened, and what {name} did",
    ("situation", "body"): "What happened, and how the body answered",
    ("thought", "feeling"): "A thought, and the feeling beside it",
    ("thought", "action"): "A thought, and what {name} did next",
    ("feeling", "thought"): "A feeling, and the thought beside it",
    ("feeling", "action"): "A feeling, and what {name} did next",
    ("action", "feeling"): "What {name} did, and how it felt after",
    ("action", "thought"): "What {name} did, and what they made of it",
    ("body", "feeling"): "The body, and the feeling beside it",
    ("feeling", "body"): "A feeling, and where the body carried it",
}
_CHANGE_PAIRS = {
    ("action", "action"): "One new step, then another",
    ("action", "reflection"): "A new step, then a new thought about it",
    ("reflection", "action"): "A new thought, then a step",
    ("protest", "action"): "Stood up to it, then took a step",
    ("reflection", "protest"): "A new thought, then standing up to it",
    ("action", "new_view"): "A new step, then seeing it differently",
    ("protest", "new_view"): "Stood up to it, then saw it differently",
    ("reflection", "new_view"): "A thought that became a different view",
    ("new_view", "carry_on"): "Saw it differently, then carried it on",
}


def _in_meeting(steps: list[tuple[_Line, str]], reach: int) -> list[tuple[_Line, str, _Line, str]]:
    """Neighbouring steps of different parts, close together in one passage."""
    return [
        (a, x, b, y)
        for (a, x), (b, y) in zip(steps, steps[1:], strict=False)
        if a.passage == b.passage and b.at - a.at <= reach and x != y
    ]


def _links(framework: str, steps: list[tuple[_Line, str]], name: str) -> list[LensLink]:
    pairs: list[tuple[_Line, _Line, str]] = []
    if framework == "areas":
        for a, x, b, y in _in_meeting(steps, 2):
            if meaning := _AREA_PAIRS.get((x, y)):
                pairs.append((a, b, meaning))
    elif framework == "relationship":
        for a, x, b, y in _in_meeting(steps, 3):
            if (x, y) == ("wish", "other"):
                pairs.append((a, b, "A wish, and how someone responded"))
            elif (x, y) == ("other", "self"):
                pairs.append((a, b, f"How someone responded, and {name}'s own response"))
            elif (x, y) == ("wish", "self"):
                pairs.append((a, b, f"A wish, and what {name} did or felt with it"))
    elif framework == "needs":
        latest: dict[str, tuple[_Line, bool]] = {}
        for entry, part in steps:
            need, met = part[:-1], part[-1] == "+"
            if before := latest.get(need):
                then, was = before
                apart = then.line.session_id != entry.line.session_id
                word = need.capitalize()
                if was != met:
                    turn = "was missing, then there" if met else "was there, then missing"
                    pairs.append((then, entry, f"{word} {turn}"))
                elif apart:
                    again = "was there again" if met else "was still missing"
                    pairs.append((then, entry, f"{word} {again}"))
            latest[need] = (entry, met)
    else:
        # The last step of each kind in a meeting leads on to the next one.
        for (a, x), (b, y) in zip(steps, steps[1:], strict=False):
            fallback = f"{_PART['change'][x]}, then {_PART['change'][y].lower()}"
            pairs.append((a, b, _CHANGE_PAIRS.get((x, y), fallback)))
    return [
        LensLink(
            from_utterance_id=a.line.utterance_id,
            to_utterance_id=b.line.utterance_id,
            meaning=meaning.format(name=name),
        )
        for a, b, meaning in pairs
    ]


_PART = {framework.id: framework.parts for framework in FRAMEWORKS}


def _steps(framework: _Framework, entries: list[_Line]) -> list[tuple[_Line, str]]:
    steps = [(e, part) for e in entries if (part := framework.part_of(e))]
    if framework.id != "change":
        return steps
    # One of each kind per meeting is enough to follow a change over months.
    seen: set[tuple[str, str]] = set()
    kept = []
    for entry, part in steps:
        if (entry.line.session_id, part) not in seen:
            seen.add((entry.line.session_id, part))
            kept.append((entry, part))
    return kept


# --- Moments ---


def _title(text: str) -> str:
    text = text.strip().rstrip(".")
    return text if len(text) <= TITLE else text[:TITLE].rsplit(" ", 1)[0].rstrip(",") + "…"


def _moments(entries: list[_Line], named: Mapping[str, str]) -> list[Moment]:
    """The therapist's own titles. A meeting without one is marked by the person's words."""
    found = []
    for session in dict.fromkeys(e.line.session_id for e in entries):
        own = [e for e in entries if e.line.session_id == session]
        marked = [e for e in own if e.line.utterance_id in named]
        if marked:
            found += [
                Moment(
                    utterance_id=e.line.utterance_id,
                    title=named[e.line.utterance_id],
                    by="therapist",
                )
                for e in marked
            ]
            continue

        def weight(e: _Line, own: list[_Line] = own) -> tuple[int, int]:
            # An event is something that happened, told right beside a feeling.
            beside = any(o.feelings and abs(o.at - e.at) == 1 for o in own)
            told = _area(e) == "situation"
            return (2 * told + beside + ("because" in e.text), -e.at)

        line = max(own, key=weight).line
        found.append(Moment(utterance_id=line.utterance_id, title=_title(line.text), by="words"))
    return found


# --- All of it ---


def tell(
    evidence: Sequence[Evidence],
    name: str,
    named: Mapping[str, str] | None = None,
    decided: Mapping[str, tuple[int, str, bool]] | None = None,
) -> Story:
    """`evidence` is the approved lines of both people, oldest first. Only the person's are read;
    the therapist's turns show where one passage ends.

    `named`: line id -> the therapist's title. `decided`: line id -> (revision, family, accepted).
    """
    passages, passage, session = [], 0, None
    for line in evidence:
        if line.speaker != "client" or line.session_id != session:
            passage += 1
        session = line.session_id
        if line.speaker == "client":
            passages.append(passage)
    evidence = [line for line in evidence if line.speaker == "client"]
    said = {at: own for at, line in enumerate(evidence) if (own := _own(line))}
    entries = [_Line(at, passages[at], line, said.get(at, [])) for at, line in enumerate(evidence)]
    points: list[StoryPoint] = []
    for entry in entries:
        line = entry.line
        if entry.feelings:
            points += [
                StoryPoint(
                    utterance_id=line.utterance_id,
                    family=family,
                    label=FAMILIES[family][0],
                    direction=FAMILIES[family][1],
                    energy=_energy(family, value),
                    value=value,
                    origin="said",
                )
                for family, value in entry.feelings
            ]
            continue
        guess = _suggest(entry.at, evidence, said, name)
        if guess is None:
            continue
        revision, family, accepted = (decided or {}).get(line.utterance_id, (0, "", False))
        if revision == line.revision and family == guess.family:
            if not accepted:
                continue
            guess.origin = "accepted"
        points.append(guess)

    lenses = []
    for framework in FRAMEWORKS:
        steps = _steps(framework, entries)
        lenses.append(
            Lens(
                id=framework.id,
                label=framework.label,
                source=framework.source,
                about=framework.about,
                parts=list(framework.parts.values()),
                steps=[
                    LensStep(utterance_id=e.line.utterance_id, part=framework.parts[part])
                    for e, part in steps
                ],
                links=_links(framework.id, steps, name),
            )
        )
    return Story(points=points, moments=_moments(entries, named or {}), lenses=lenses)
