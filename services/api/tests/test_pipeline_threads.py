"""Feelings across meetings: which kinds return, and which lines are linked."""

from datetime import UTC, datetime, timedelta

import numpy as np
import pytest

from app.models.contracts import Evidence
from app.pipeline.extract import extract_with_rules
from app.pipeline.families import FAMILIES, family_of
from app.pipeline.lexicon import DIRECTION
from app.pipeline.threads import thread
from app.providers import meaning


def said(*meetings: list[str]) -> list[Evidence]:
    lines = []
    start = datetime(2026, 9, 1, tzinfo=UTC)
    for s, texts in enumerate(meetings):
        for n, text in enumerate(texts):
            id = f"m{s}-{n}"
            context = extract_with_rules(text, id, 1, [])
            lines.append(
                Evidence(
                    utterance_id=id,
                    session_id=f"s{s}",
                    session_label=f"Session {s}",
                    occurred_at=start + timedelta(days=14 * s, minutes=n),
                    t_start_ms=n * 60_000,
                    speaker="client",
                    text=text,
                    revision=1,
                    topic=context.topic,
                    verification="confirmed",
                    corrected=False,
                    items=context.items,
                )
            )
    return lines


def test_every_feeling_word_has_a_family_with_the_same_direction():
    for word, direction in DIRECTION.items():
        family = family_of(word)
        assert family, word
        assert FAMILIES[family][1] == direction, word


def test_different_words_of_one_kind_are_seen_together():
    found = thread(said(["I felt ignored at lunch."], ["I felt invisible at the gym."]), set())
    assert [(f.id, [m.value for m in f.mentions]) for f in found.families] == [
        ("left_out", ["Ignored", "Invisible"])
    ]


def test_only_the_clients_own_real_feelings_count():
    lines = said(["My brother was angry.", "I would be sad if the dog left."], ["I bought bread."])
    assert thread(lines, set()).families == []


def test_a_feeling_that_turned_around_cites_both_lines_and_what_they_are_about():
    lines = said(
        ["I feel unsafe at night because of the alarm."],
        ["It was about the alarm at night.", "I felt safe."],
    )
    (link,) = thread(lines, set()).links
    assert (link.kind, link.from_value, link.to_value) == ("changed", "Unsafe", "Safe")
    assert (link.from_utterance_id, link.to_utterance_id) == ("m0-0", "m1-1")
    assert (link.from_about_id, link.to_about_id) == (None, "m1-0")


def test_a_dismissed_link_and_lines_of_one_meeting_are_not_linked():
    lines = said(["I was nervous about the exam."], ["I was nervous about the exam results."])
    assert len(thread(lines, set()).links) == 1
    assert thread(lines, {("m1-0", "m0-0")}).links == []
    assert thread(said([e.text for e in lines]), set()).links == []


def test_the_same_feeling_about_something_else_is_not_linked():
    lines = said(["I was angry about the parking ticket."], ["I was angry at my cousin's joke."])
    found = thread(lines, set())
    assert found.links == []
    assert len(found.families[0].mentions) == 2


def test_the_model_joins_lines_that_share_no_words(monkeypatch: pytest.MonkeyPatch):
    lines = said(["I was scared in the lift."], ["I felt calm in the elevator."])
    assert thread(lines, set()).links == []
    monkeypatch.setattr(meaning, "vectors", lambda texts: np.ones((len(texts), 1)))
    found = thread(lines, set())
    assert found.by_meaning
    assert [link.kind for link in found.links] == ["changed"]


def test_a_missing_model_falls_back_to_words(monkeypatch: pytest.MonkeyPatch):
    def missing(download: bool = False) -> None:
        raise FileNotFoundError

    monkeypatch.setattr(meaning, "_load", missing)
    monkeypatch.setattr(meaning, "_model", None)
    monkeypatch.setattr(meaning, "_failed", False)
    monkeypatch.setattr(meaning.get_settings(), "embedding_provider", "local")
    assert meaning.vectors(["a"]) is None
    assert not meaning.enabled()


@pytest.mark.skipif(not list(meaning.FOLDER.glob("models--*")), reason="model not downloaded")
def test_the_real_model_puts_close_meanings_together(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(meaning, "_failed", False)
    monkeypatch.setattr(meaning.get_settings(), "embedding_provider", "local")
    found = meaning.vectors(["The subtitles stopped.", "The captions froze.", "I baked bread."])
    assert found is not None
    near = found @ found.T
    assert near[0][1] > 0.5 > near[0][2]
