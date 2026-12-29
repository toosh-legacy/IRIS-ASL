"""What a feeling was about, named as an event: "Two people talked at once", not "minute 20".

Found by keywords and word order, and always in the person's own words. The feeling's own line comes
first ("because", "when", "about"), then the line that was told just before it, under the
therapist's title if it has one. Told together is all this says: an event is not named as a cause.
"""

import re
from collections.abc import Mapping, Sequence

from app.models.contracts import Event, Evidence, StoryPoint
from app.pipeline.insights import about, names_in
from app.pipeline.lexicon import topic_of, words

REACH = 2  # lines before a feeling that can still name its event
LONGEST = 56
_TAGS = {"Workplace communication": "Work", "Health appointments": "Health"}

_LINK = re.compile(
    r"\b(?:because of|because|when|after|before|while|about|during|at|in|with|for|by)\b\s+"
    r"|^\W*(?:\w+ )?that\s+(?!surprised|was|is\b)",
    re.I,
)
# Words that name nothing by themselves: "I felt calm after that."
_VAGUE = set(
    "a about after again all am an and are at be been before could day did do does else even ever "
    "every everything first for from get go going got had happened has have he her him his hour i "
    "in is it its just knew know last least like long made make me minute moment more morning most "
    "my myself never next night no not now of on once one or our own part read really said same "
    "saw say second see sent she so some something still such than that the their them then there "
    "they thing things think thought this time to today told too took us very was way we week "
    "were what when while whole will with would yes yesterday you your afternoon evening".split()
)
# Where a long sentence can stop and still make sense.
_STOP = re.compile(
    r", (?=and |but |so |which |or )|[;:]|"
    r",? (?=(?:and then|and|but|because|so that|so|which|while|before|until|when) )"
)
_LOOSE = re.compile(
    r"(?:[ ,]+(?:and|but|because|so|when|that|the|a|then|or|if"
    r"|about|of|with|to|for|at|in|on|from))+$",
    re.I,
)
_ASIDE = re.compile(
    r"^(?:please|part of me|maybe|thank|it (?:is|was)|i (?:want|would|hope|do|don't|think|thought"
    r"|know|can|can't|could|get|need|like)\b)",
    re.I,
)
# A sensation or a stretch of time is not an event.
_BODY = re.compile(
    r"\b(?:hands? w|heart|stomach|headache|shoulders|chest|throat|shak|cry|cried)", re.I
)
_TIME = re.compile(
    r"^(?:the|a|an|one|my|this|most|all) (?:first |last |whole |of )*"
    r"(?:time|day|hour|minute|moment|while|week|evening|morning|afternoon|night|it)\b",
    re.I,
)
_OPENING = re.compile(
    r"^(?:(?:yes|no|well|and|but|so|then|today|yesterday|also|because)\b[,.]? )+", re.I
)
_SELF = re.compile(r"^I (?:had |have |just |also )?(?=[a-z])")
_FELT = re.compile(r"\b(?:I|it) (?:\w+ )?(?:feel|felt|am|was|made me feel)\b", re.I)


def _names_something(text: str) -> bool:
    return any(word.removesuffix("'s") not in _VAGUE for word in words(text))


def _short(text: str) -> str:
    """The first part of a sentence that stands alone, short enough to be a label."""
    text = _OPENING.sub("", text.strip()).strip(" .,!")
    for stop in _STOP.finditer(text):
        if stop.group().startswith(",") or len(text[: stop.start()].split()) >= 3:
            text = text[: stop.start()]
            break
    text = _LOOSE.sub("", text)
    if len(text) > LONGEST:
        text = _LOOSE.sub("", text[:LONGEST].rsplit(" ", 1)[0]).rstrip(" ,") + "…"
    text = _SELF.sub("", text)
    return text[:1].upper() + text[1:]


def _sentences(text: str) -> list[str]:
    return [part for part in re.split(r"(?<=[.!?]) ", text.strip()) if part]


def _in_line(text: str, value: str) -> str:
    """What the feeling's own line says it was about."""
    own = next((one for one in _sentences(text) if value.lower() in one.lower()), text)
    rest = own[own.lower().find(value.lower()) + len(value) :]
    if re.search(rf"\bso {re.escape(value)}\b", own, re.I):
        rest = re.sub(r"^\W*that\b.*", "", rest)  # "so happy that ..." tells what followed
    # "At the clinic because the nurse spoke too fast": the reason says more than the place.
    links = sorted(_LINK.finditer(rest), key=lambda link: "because" not in link.group().lower())
    for link in links:
        # ", and that" starts another thought.
        if not re.search(r",? (?:and|but) ", rest[: link.start()]):
            title = _short(rest[link.end() :])
            if title and not _TIME.match(title) and not _BODY.search(title):
                return title if _names_something(title) or len(title.split()) > 1 else ""
    return ""


def _told(text: str) -> str:
    """What happened, if this line says so, and not one more feeling, a wish or a question."""
    for one in _sentences(text):
        plain = _OPENING.sub("", one)
        if "?" in one or len(plain.split()) < 4 or _FELT.match(plain) or _ASIDE.match(plain):
            continue
        title = _short(_FELT.split(plain)[0] if _FELT.search(plain) else plain)
        if len(title.split()) > 1 and _names_something(title) and not _BODY.search(title):
            return title
    return ""


def _by_model(line: Evidence) -> str:
    """The name Claude gave, when a key is set. Its words were checked against the line's own."""
    return next(
        (
            item.value[:1].upper() + item.value[1:]
            for item in line.items
            if item.origin == "model" and item.kind == "situation" and len(item.value) <= LONGEST
        ),
        "",
    )


def name_events(
    lines: Sequence[Evidence],
    passages: Sequence[int],
    points: Sequence[StoryPoint],
    named: Mapping[str, str],
) -> list[Event]:
    """One for each line with a feeling that was said or kept. `lines` are the person's own."""
    felt: dict[str, list[StoryPoint]] = {}
    for point in points:
        if point.origin != "suggested":
            felt.setdefault(point.utterance_id, []).append(point)
    names, found = names_in(lines), []
    for at, line in enumerate(lines):
        if line.utterance_id not in felt:
            continue
        # The same answer first, then the end of the one before: a question can come between.
        near = [
            lines[place]
            for place in range(at - 1, max(-1, at - 1 - REACH), -1)
            if line.session_id == lines[place].session_id and passages[at] - passages[place] <= 1
        ]
        own = named.get(line.utterance_id) or _by_model(line)
        marked = next((one for one in near if one.utterance_id in named), None)
        source, title = line, own or _in_line(line.text, felt[line.utterance_id][0].value)
        # "After I sent it" is enough once a tag says what "it" was.
        here = [label for one in (line, *near) for label in about(one.text, names)]
        clear = title and (here or _names_something(title))
        if not own and not clear:
            if marked:
                source, title = marked, named[marked.utterance_id]
            else:
                title, source = next(
                    (
                        (short, one)
                        for one in near
                        if one.utterance_id not in felt
                        and (short := _by_model(one) or _told(one.text))
                    ),
                    (title, line),
                )
        # Who or what it was with, from the same lines, nearest first. Else the part of life.
        matters = [
            label for one in (source, line, *near) for label in about(one.text, names).values()
        ]
        tag = next((m for m in matters if m.lower() not in title.lower()), "")
        if any(m.lower() in title.lower() for m in matters):
            tag = ""
        if not matters:
            part = topic_of(f"{source.text} {line.text}") or ""
            tag = _TAGS.get(part, part)
        found.append(
            Event(
                utterance_id=line.utterance_id,
                from_utterance_id=source.utterance_id,
                title=title,
                tag=tag,
                feelings=felt[line.utterance_id],
            )
        )
    return found
