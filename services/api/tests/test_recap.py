"""The drafted note: every sentence rests on real lines, and a model is never required."""

from datetime import UTC, datetime
from typing import Any

from app.models.contracts import ContextItem, Evidence
from app.pipeline import recap, summary


def line(n: int, text: str, feeling: str | None = None, **change: Any) -> Evidence:
    items = (
        [
            ContextItem(
                id=f"i{n}",
                kind="reported_feeling",
                value=feeling,
                subject="client",
                time_context="past",
                source_span=text,
                origin="rules",
            )
        ]
        if feeling
        else []
    )
    return Evidence(
        **{
            "utterance_id": f"u{n}",
            "session_id": "s",
            "session_label": "Visit",
            "occurred_at": datetime(2026, 12, 31, tzinfo=UTC),
            "t_start_ms": n * 1000,
            "speaker": "client",
            "text": text,
            "revision": 1,
            "verification": "confirmed",
            "items": items,
            **change,
        }
    )


LINES = [line(1, "I felt nervous.", "nervous"), line(2, "I felt relieved.", "relieved")]


def note(*points: tuple[str, str, list[int]]) -> recap.Note:
    return recap.Note.model_validate(
        {"points": [{"kind": k, "text": t, "lines": n} for k, t, n in points]}
    )


def test_a_note_keeps_only_what_the_lines_support() -> None:
    found = recap.to_items(
        note(
            ("feeling", "Felt “nervous”.", [1]),
            ("overview", "The meeting went from hard to better.", [1, 2]),
            ("feeling", "Said “I felt furious”.", [1]),
            ("want", "Wants slides early.", [9]),
            ("change", "Felt better.", []),
        ),
        LINES,
        recap.prefix(LINES),
    )
    assert [i.text for i in found] == [
        "In short: The meeting went from hard to better.",
        "Mood and why: Felt “nervous”.",
    ]
    assert found[0].source_utterance_ids == ["u1", "u2"]
    assert summary.is_untouched(found, "draft")


def test_a_changed_line_asks_for_a_new_note_but_order_does_not() -> None:
    assert recap.prefix(LINES) == recap.prefix(LINES[::-1])
    assert recap.prefix(LINES) != recap.prefix([LINES[0], line(2, "I felt tired.")])


def test_without_a_model_the_moods_are_listed_in_order() -> None:
    assert [i.text for i in recap.by_rules(LINES[::-1])] == [
        "Moods, in order: nervous, then relieved."
    ]
    assert recap.by_rules(LINES[:1]) == []
