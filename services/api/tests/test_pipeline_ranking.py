"""Lexical ranking rules, on lines that are in neither half of the blind evaluation set."""

from datetime import UTC, datetime, timedelta

from app.pipeline.extract import extract_with_rules
from app.pipeline.retrieve import Record, rank

NOW = datetime(2026, 12, 1, tzinfo=UTC)


def found(query: str, *lines: str) -> list[str]:
    def topic(text: str) -> str | None:
        return extract_with_rules(text, "u", 1, []).topic

    records = [Record(t, t, topic(t), NOW - timedelta(days=i)) for i, t in enumerate(lines)]
    return [m.record.text for m in rank(query, topic(query), records)]


def test_small_talk_finds_nothing():
    lines = ("Yes, thank you.", "I did not understand the letter.", "I am okay.")
    assert found("Yes okay, I understand, thanks.", *lines) == []


def test_a_shared_person_is_weaker_than_a_shared_matter():
    rent = "My uncle lent me money for the bill."
    assert found("My uncle asked for the money back.", "My uncle has a beard.", rent) == [rent]


def test_meet_is_not_a_meeting():
    assert found("Can we meet on Monday?", "The meeting was dull.") == []


def test_same_matter_in_other_words():
    line = "The subtitles were missing at the cinema."
    assert found("The film had no captions.", line, "I bought bread.") == [line]


def test_length_of_history_does_not_hide_a_match():
    line = "The dog next door barks at night."
    filler = [f"Line {'abcdefghij'[i % 10]}{'klmnopqrst'[i // 10]} about soup." for i in range(99)]
    assert found("That dog barks and I cannot rest.", line, *filler)[:1] == [line]


def test_a_search_for_a_feeling_keeps_every_line_that_states_it():
    far = Record("far", "I was excluded from the choir.", None, NOW, closeness=0.1)
    near = Record("near", "I left the meeting out of boredom.", None, NOW, closeness=0.9)
    question = "When was I excluded from a meeting?"
    assert {m.record.id for m in rank(question, None, [near, far], search=True)} == {"near", "far"}
    assert [m.record.id for m in rank(question, None, [near, far])] == ["near"]
