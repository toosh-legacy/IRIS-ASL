"""Explicit statements -> candidate context. Two engines, one validator, no inference."""

import hashlib
import logging
import re
from collections.abc import Iterable
from dataclasses import dataclass, replace

from app.config import LLM_MODELS, get_settings
from app.models.contracts import (
    ContextItem,
    ContextKind,
    Origin,
    Role,
    Subject,
    TimeContext,
    UtteranceContext,
)
from app.pipeline.feelings import QUOTED, Feeling, find_feelings, sentences, tokenize
from app.pipeline.lexicon import TOPICS, stem, topic_of, words
from app.providers.llm import LlmUnavailable, read_line

log = logging.getLogger(__name__)

MAX_VALUE = 120
MAX_ITEMS = 12
UNSUPPORTED = "Part of this line could not be tied to the speaker's exact words."
MODEL_REASONS = {
    "unclear_subject": "It is not clear who this line is about.",
    "unclear_time": "It is not clear when this happened.",
    "unclear_meaning": "The meaning of this line is not clear.",
}
# Glue a paraphrase may add. Anything else, a "not" above all, must be the speaker's.
_GLUE = set("a an the to of in on at for with and i me my is am are was were be been".split())
_PLAIN = re.compile(r"[A-Za-z0-9 .,;:'’()/&-]*[A-Za-z][A-Za-z0-9 .,;:'’()/&-]*")
_NARRATOR = re.compile(r"\b(?:i|me|my|myself)\b", re.I)
_SAYING_SO = re.compile(r"^I(?:['’]m|\s+(?:am|was|feel|felt|also|just|really))*\s+", re.I)
_NEGATION = re.compile(r"\b(?:not|never|no longer|without)\b|n['’]t\b", re.I)
# The tool never scores or labels a person clinically, even in their own words.
_CLINICAL = re.compile(
    r"\d|%|\b(?:diagnos\w*|disorder\w*|symptom\w*|sever(?:e|ity)|risk\w*|suicid\w*|psycho\w*"
    r"|patholog\w*|relaps\w*|depression|ptsd|adhd|bipolar)\b",
    re.I,
)


@dataclass(frozen=True)
class Candidate:
    kind: ContextKind
    value: str
    subject: Subject
    time: TimeContext
    span: str


async def extract(
    text: str,
    utterance_id: str,
    revision: int,
    speaker: Role,
    recent: list[str],
    *,
    local_only: bool = False,
) -> UtteranceContext:
    if speaker != "client":
        return UtteranceContext(utterance_id=utterance_id, source_revision=revision)
    settings = get_settings()
    if settings.llm_provider in LLM_MODELS and not local_only:
        try:
            output = await read_line(settings, text, utterance_id, recent)
        except LlmUnavailable:
            pass  # The rules engine answers instead, and its items say so (origin "rules").
        except Exception as exc:
            # Name only: the message of such an error can quote the transcript.
            log.warning("context model answer unusable: %s", type(exc).__name__)
        else:
            reason = MODEL_REASONS[output.clarification_reason or "unclear_meaning"]
            return validate(
                [
                    Candidate(i.kind, i.value, i.subject, i.time_context, i.source_span)
                    for i in output.items
                ],
                text=text,
                utterance_id=utterance_id,
                revision=revision,
                origin="model",
                topic=output.topic,
                reason=reason if output.needs_clarification else None,
            )
    return extract_with_rules(text, utterance_id, revision, recent)


def extract_with_rules(
    text: str, utterance_id: str, revision: int, recent: list[str]
) -> UtteranceContext:
    feelings = find_feelings(text)
    return validate(
        [*_feeling_candidates(text, feelings), *_other_candidates(text)],
        text=text,
        utterance_id=utterance_id,
        revision=revision,
        origin="rules",
        topic=topic_of(text, recent),
        reason=next((f.reason for f in feelings if f.verdict == "unclear"), None),
    )


def client_feelings(items: Iterable[ContextItem]) -> list[ContextItem]:
    """Feelings the client reported as their own and as real, not imagined."""
    return [
        i
        for i in items
        if i.kind == "reported_feeling"
        and i.subject == "client"
        and i.time_context != "hypothetical"
    ]


# --- Validation: every item of either engine passes here. ---


def validate(
    candidates: Iterable[Candidate],
    *,
    text: str,
    utterance_id: str,
    revision: int,
    origin: Origin,
    topic: str | None,
    reason: str | None,
) -> UtteranceContext:
    verdicts = find_feelings(text)
    items: list[ContextItem] = []
    seen: set[tuple[str, str, str, str]] = set()
    for candidate in candidates:
        value = " ".join(candidate.value.split())[:MAX_VALUE].strip(" .,;")
        time = candidate.time
        if (
            not candidate.span.strip()
            or not _on_word_edges(text, candidate.span)
            or not value
            or _CLINICAL.search(value)
        ):
            reason = reason or UNSUPPORTED
            continue
        if candidate.kind == "reported_feeling":
            candidate = _with_its_i(candidate, text)
            value = _feeling_word(value, candidate.span, verdicts)
            problem, time = _check_feeling(candidate, value, text, verdicts)
            if problem is not None:
                reason = reason or problem or None
                continue
        elif not (
            _PLAIN.fullmatch(value)
            and {stem(w) for w in words(value) if w not in _GLUE} <= span_stems(candidate.span)
        ):
            # The wording is not the speaker's; the span always is.
            value = candidate.span[:MAX_VALUE]
            if _CLINICAL.search(value):
                reason = reason or UNSUPPORTED
                continue
        if candidate.kind == "patient_goal" and not _NARRATOR.search(candidate.span):
            reason = reason or UNSUPPORTED
            continue
        subject = candidate.subject
        if subject == "client" and not _NARRATOR.search(candidate.span):
            subject = "unknown"  # nothing in the quote says it was the speaker
        value = value[:1].upper() + value[1:]
        key = (candidate.kind, value.lower(), subject, time)
        if key in seen or len(items) >= MAX_ITEMS:
            continue
        seen.add(key)
        digest = hashlib.sha256(
            "\0".join([utterance_id, str(revision), *key, candidate.span]).encode()
        ).hexdigest()
        items.append(
            ContextItem(
                id=f"ctx_{digest[:24]}",
                kind=candidate.kind,
                value=value,
                subject=subject,
                time_context=time,
                source_span=candidate.span,
                origin=origin,
            )
        )
    return UtteranceContext(
        utterance_id=utterance_id,
        source_revision=revision,
        topic=topic if topic in TOPICS else None,
        items=items,
        needs_clarification=reason is not None,
        clarification_reason=reason,
    )


def span_stems(span: str) -> set[str]:
    return {stem(w) for w in words(span)}


def _feeling_word(value: str, span: str, verdicts: list[Feeling]) -> str:
    """ "I felt smart for the first time" is the feeling "smart". A model may quote it all."""
    within = f" {' '.join(words(value))} "
    for f in verdicts:
        label = " ".join(words(f.label))
        if f" {label} " in within and f.label.lower() in span.lower().replace("’", "'"):
            return f.label
    return _SAYING_SO.sub("", value) or value


# "I missed it and felt sad": the "I" is before the "and". Anyone else in between could be the one.
_SHARED_I = re.compile(
    r"\bI\s+(?:(?!\b(?:I|he|she|they|we|it|you|who|that)\b)[^.,;!?\n])*\band\s+$"
)


def _with_its_i(candidate: Candidate, text: str) -> Candidate:
    """A model may quote only "felt sad". The quote has to show whose feeling it is."""
    span = candidate.span
    if candidate.subject != "client" or _NARRATOR.search(span):
        return candidate
    if not re.match(r"(?:feel|felt|was|am)\b", span) or text.count(span) != 1:
        return candidate
    shared = _SHARED_I.search(text[: text.index(span)])
    return replace(candidate, span=shared[0] + span) if shared else candidate


def _check_feeling(
    c: Candidate, value: str, text: str, verdicts: list[Feeling]
) -> tuple[str | None, TimeContext]:
    """Returns a problem (empty when the feeling is simply not there) and the time to use."""
    if value.lower() not in c.span.lower().replace("’", "'"):
        return UNSUPPORTED, c.time
    if c.subject == "other":
        return None, c.time
    if c.subject == "unknown" or not _NARRATOR.search(c.span):
        return UNSUPPORTED, c.time
    start = text.index(c.span)
    end = start + len(c.span)
    known = [
        f for f in verdicts if f.label.lower() == value.lower() and f.start < end and f.end > start
    ]
    if known:
        accepted = next((f for f in known if f.verdict == "client"), None)
        if accepted is None:
            verdict = known[0]
            return ("" if verdict.verdict == "negated" else verdict.reason or UNSUPPORTED), c.time
        # The grammar settles these; a model may not move a feeling in time.
        return None, accepted.time
    if _NEGATION.search(c.span):
        return "", c.time
    if text[:start].count('"') % 2 or text[:start].count("“") > text[:start].count("”"):
        return QUOTED, c.time
    if c.time == "current" and re.search(r"\btoday\b", text, re.I):
        return None, "today"
    return None, c.time


def _on_word_edges(text: str, span: str) -> bool:
    start = text.find(span)
    while start >= 0:
        before = text[start - 1 : start] if start else ""
        after = text[start + len(span) :][:1]
        cuts_word = (before.isalnum() and span[0].isalnum()) or (
            after.isalnum() and span[-1].isalnum()
        )
        if not cuts_word:
            return True
        start = text.find(span, start + 1)
    return False


# --- Rules engine ---


def _feeling_candidates(text: str, feelings: list[Feeling]) -> list[Candidate]:
    return [
        Candidate("reported_feeling", f.label, f.verdict, f.time, text[f.start : f.end])
        for f in feelings
        if f.verdict == "client" or f.verdict == "other"
    ]


_STOP = r"[,.;!?\n—–]|$"
_END = rf"(?=\s*(?:{_STOP}|\b(?:because|but|so|when|although|though|while|since|until|and I)\b))"
_LEAD = r"\bI(?:\s+(?:just|then|finally|also|even|have|had|recently|usually|already))*\s+"
_ACTIONS = "|".join(
    "stopped started asked told left went avoided attended joined skipped shared emailed messaged "
    "texted called talked spoke decided tried cancelled canceled kept quit wrote explained "
    "requested practiced practised moved stayed met visited signed waited walked arrived missed "
    "booked bought finished applied learned turned closed sent invited helped took made gave ran "
    "drove read sat stood brought paid began chose broke cried".split()
)
# Regular past forms count too, except those that name a state, a wish or an opinion.
_STATES = "|".join(
    "need want seem hope wish plan like love hate enjoy worri panick us fear dread believ think "
    "wonder assum expect realiz realis look sound appear exist belong matter doubt suppos agre "
    "guess prefer deserv sign".split()
)
_REGULAR = rf"(?!(?:{_STATES})e?d\b)[a-z]{{3,}}ed"
_SAID = r"said (?:no|yes|sorry|goodbye)"
_ACTION = re.compile(rf"{_LEAD}((?:{_ACTIONS}|{_REGULAR}|{_SAID})\b.*?){_END}")
_PLANNING = re.compile(
    rf"\bI(?:\s+am|['’]m)\s+((?:planning|preparing|practicing|learning)\b.*?){_END}"
)
_THOUGHT = re.compile(
    rf"{_LEAD}((?:(?:didn['’]t|did not|don['’]t|do not)\s+"
    rf"(?:know|understand|think|believe|expect)|thought|wondered|realized|realised|believed"
    rf"|expected|assumed|think|believe|wonder)\b.*?){_END}"
)
_GOAL = re.compile(
    r"\bI(?:\s+(?:really|still|also|just))*"
    r"(?:\s+(?:want|hope|would like|would love)|['’]d (?:like|love))"
    rf"\s+((?:(?!to\b)\w+\s+){{0,3}}to\b.*?){_END}"
)
_PLAN = re.compile(
    r"(?:\bI(?:\s+(?:really|still|also|just))*\s+(?:plan|intend|aim)"
    r"|\bI(?:\s+am|['’]m)\s+(?:trying|hoping|determined)"
    rf"|\b[Mm]y\s+(?:\w+\s+)?(?:goal|aim|plan)\s+is)\s+(to\b.*?){_END}"
)
# "I feel like nobody listens" states an opinion; "I felt like an outsider" does not get here.
_OPINION = re.compile(
    rf"{_LEAD}(?:feel|felt)\s+(?:like|that)\s+"
    rf"((?:he|she|they|we|it|nobody|no one|everyone|everybody|people|my|the)\s+\w+.*?){_END}"
)
_ABILITY = re.compile(
    r"\bI\s+((?:could|can)(?:\s*not|n['’]t|)\s+(?:\w+\s+)?"
    rf"(?:see|follow|watch|understand|hear|read|join|participate|reach)\b.*?){_END}"
)
_EVENT = re.compile(
    r"\b(?:before|during|in|at|after|about)\s+(?:(?:the|a|an|my|our|that|this)\s+)?"
    r"((?:\w+\s+){0,2}?(?:meetings?|interviews?|appointments?|class(?:es)?|presentations?|calls?"
    r"|part(?:y|ies)|dinners?|shifts?|trainings?|standups?|reviews?|conferences?|exams?"
    r"|workshops?|weddings?|lunch))\b",
    re.I,
)
_CAUSE = re.compile(rf"\bbecause\s+(?!of\b|I\b)(\S+\s+\S+\s*.*?)(?=\s*(?:{_STOP}|\b(?:but|so)\b))")
_BODY = re.compile(
    r"\b([Mm]y\s+(?:head|stomach|chest|heart|hands?|shoulders?|back|neck|throat|eyes?|arms?)\s+"
    r"(?:was|were|is|are|felt|feels?|hurts?|ached?|aches|raced?|races|started|got)\b.*?)" + _END
)
_BODILY = re.compile(
    r"\b(I\s+(?:felt|feel|was|am|got)\s+(?:(?:so|very|really|a bit)\s+)?"
    r"(?:dizzy|nauseous|shaky|sweaty|lightheaded|short of breath))\b"
)
_IMAGINED = re.compile(r"\b(?:if|unless|would|wish|imagine|maybe|might)\b", re.I)
_PAST_TENSE = re.compile(r"\b(?:was|were|felt|didn['’]t|could|\w{3,}ed)\b")
_TODAY = re.compile(r"\b(?:today|tonight|this (?:morning|afternoon|evening))\b", re.I)


def _other_candidates(text: str) -> list[Candidate]:
    found: list[Candidate] = []
    for sentence in sentences(tokenize(text)):
        if sentence[-1].word != "?" and not any(t.word == '"' or t.quoted for t in sentence):
            found += _statements(text[sentence[0].start : sentence[-1].end])
    return found


def _statements(body: str) -> list[Candidate]:
    today = bool(_TODAY.search(body))
    tense: TimeContext = "today" if today else "past" if _PAST_TENSE.search(body) else "unknown"
    patterns: list[tuple[ContextKind, re.Pattern[str], TimeContext]] = [
        ("reported_thought", _THOUGHT, tense),
        ("reported_thought", _OPINION, tense),
        ("reported_action", _ACTION, "today" if today else "past"),
        ("reported_action", _PLANNING, "current"),
        ("patient_goal", _GOAL, "current"),
        ("patient_goal", _PLAN, "current"),
        ("situation", _ABILITY, tense),
        ("reported_sensation", _BODY, tense),
        ("reported_sensation", _BODILY, tense),
        ("situation", _CAUSE, tense),
    ]
    found: list[Candidate] = []
    for kind, pattern, time in [*patterns, ("situation", _EVENT, tense)]:
        if pattern is _EVENT and any(c.kind == "situation" for c in found):
            break  # A described situation is more useful than the bare name of the event.
        for m in pattern.finditer(body):
            lead = re.split(r"[,;]|\b(?:but|because)\b", body[: m.start()])[-1]
            if kind != "patient_goal" and _IMAGINED.search(lead):
                continue
            span = m.group(1) if pattern is _CAUSE else m.group()
            subject: Subject = "client" if _NARRATOR.search(span) else "unknown"
            found.append(Candidate(kind, m.group(1), subject, time, span.strip()))
    return found
