"""Session summary: quotes of approved lines, plus whatever the therapist writes."""

import hashlib
import re
from collections.abc import Iterable, Sequence

from app.errors import ApiException
from app.models.contracts import ContextItem, Evidence, SummaryItem, TimeContext

# An untouched draft is rebuilt when evidence changes; saving renames its items to "item_...".
DRAFT = "draft_"
MAX_QUOTE = 400
MAX_ITEMS = 100
_QUOTE = re.compile(r"[“\"]([^“”\"]+)[”\"]")
_WHEN: dict[TimeContext, str] = {
    "current": ", stated in the present tense",
    "today": ", about today",
    "past": ", about the past",
    "future": ", about the future",
}


def shown(item: ContextItem) -> bool:
    """Someone else's feeling or an imagined one must not look like the client's report."""
    return item.time_context != "hypothetical" and (
        item.kind != "reported_feeling" or item.subject == "client"
    )


def _item(text: str, cites: list[str]) -> SummaryItem:
    digest = hashlib.sha256("\0".join([text, *cites]).encode()).hexdigest()[:20]
    return SummaryItem(
        id=f"{DRAFT}{digest}", text=text, source_utterance_ids=cites, origin="evidence"
    )


def draft(evidence: Sequence[Evidence]) -> list[SummaryItem]:
    lines = [e for e in evidence if e.speaker == "client" and e.verification == "confirmed"]
    topics: dict[str, list[str]] = {}
    for e in lines:
        if e.topic:
            topics.setdefault(e.topic, []).append(e.utterance_id)
    items = [_item(f"Topic: {t}.", ids[:50]) for t, ids in topics.items()]
    for e in lines:
        texts = [f"Client: “{e.text}”"] if _quotable(e.text) else []
        texts += [
            _describe(i)
            for i in e.items
            if i.kind in ("reported_feeling", "patient_goal")
            and shown(i)
            and _quotable(i.source_span)
        ]
        items += [_item(text, [e.utterance_id]) for text in dict.fromkeys(texts)]
    return items[:MAX_ITEMS]


def _quotable(text: str) -> bool:
    """Marks inside a line would end the outer quotation early when it is checked."""
    return len(text) <= MAX_QUOTE and not re.search('[“”"]', text)


def _describe(item: ContextItem) -> str:
    if item.kind == "patient_goal":
        return f"Stated goal: “{item.source_span}”"
    return f"Reported feeling{_WHEN.get(item.time_context, '')}: “{item.source_span}”"


def is_untouched(items: Iterable[SummaryItem], status: str) -> bool:
    return status == "draft" and all(i.id.startswith(DRAFT) for i in items)


def supported(items: Iterable[SummaryItem], approved: dict[str, Evidence]) -> list[SummaryItem]:
    """What may still be shown: cited lines exist, and quotations still match them."""
    return [i for i in items if _problem(i, approved) is None]


def check(items: Sequence[SummaryItem], approved: dict[str, Evidence]) -> None:
    if len({i.id for i in items}) != len(items):
        raise ApiException(422, "invalid_request", "Summary items need different ids.")
    for item in items:
        if problem := _problem(item, approved):
            raise problem


def _problem(item: SummaryItem, approved: dict[str, Evidence]) -> ApiException | None:
    cites = item.source_utterance_ids
    if (item.origin == "evidence" and not cites) or not set(cites) <= approved.keys():
        return ApiException(
            422, "invalid_citation", "Evidence items must cite approved lines from this session."
        )
    if item.origin == "evidence":
        for quote in _QUOTE.findall(item.text):
            if not any(quote.strip() in approved[c].text for c in cites):
                return ApiException(
                    422, "quote_mismatch", "A quotation does not match the line it cites."
                )
    return None


def to_save(items: Sequence[SummaryItem], approved: dict[str, Evidence]) -> list[SummaryItem]:
    """Only our own neutral wording or a plain quotation is "evidence". A sentence somebody
    rewrote is the therapist's statement, even when it cites a line."""
    check(items, approved)
    drafted = {(i.text, *i.source_utterance_ids) for i in draft(list(approved.values()))}
    saved = []
    for item in items:
        quote = item.text.strip().strip('“”"')
        verbatim = any(quote in approved[c].text for c in item.source_utterance_ids)
        known = (item.text, *item.source_utterance_ids) in drafted or verbatim
        saved.append(
            item.model_copy(
                update={
                    "id": "item_" + item.id.removeprefix(DRAFT).removeprefix("item_"),
                    "origin": item.origin if known else "clinician",
                }
            )
        )
    check(saved, approved)
    return saved
