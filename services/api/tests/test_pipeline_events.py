"""An event is named in the person's own words, never with a sensation, a question or a guess."""

import pytest

from app.models.contracts import ContextItem
from app.pipeline.story import tell
from tests.test_pipeline_threads import said


def _event(*texts, **named):
    return tell(said(list(texts)), "Jordan", named.get("named")).events[-1]


@pytest.mark.parametrize(
    ("texts", "tag", "title"),
    [
        (
            ["I felt relieved because a colleague shared the slides."],
            "",
            "A colleague shared the slides",
        ),
        (
            ["My manager cancelled the interpreter.", "I felt angry."],
            "",
            "My manager cancelled the interpreter",
        ),
        (
            ["I wrote the email.", "My hands were cold.", "I felt proud after I sent it."],
            "Email",
            "Sent it",
        ),
        (
            ["No. They said it again, more slowly.", "I felt calm after that."],
            "",
            "They said it again, more slowly",
        ),
        (["I am happy for him, and I am worried about the rent."], "Rent", ""),
        (["Did my sister call?", "I felt sad."], "Sister", ""),
        (["I felt sad."], "", ""),
    ],
)
def test_the_name_of_an_event(texts, tag, title):
    event = _event(*texts)
    assert (event.tag, event.title) == (tag, title)


def test_the_therapists_title_names_the_line_before_and_the_event_starts_where_it_was_named():
    texts = ["My manager cancelled the interpreter.", "I felt angry."]
    event = _event(*texts, named={"m0-0": "The day it began"})
    assert (event.title, event.from_utterance_id, event.utterance_id) == (
        "The day it began",
        "m0-0",
        "m0-1",
    )


def test_what_the_feeling_says_itself_beats_a_title_nearby():
    texts = [
        "My manager cancelled the interpreter.",
        "I felt worried because the nurse spoke fast.",
    ]
    assert _event(*texts, named={"m0-0": "The day it began"}).title == "The nurse spoke fast"


def test_a_guess_makes_no_event_and_another_visit_never_names_one():
    lines = said(
        ["My manager cancelled the interpreter."],
        ["Nobody answered my question.", "I felt invisible."],
    )
    events = tell(lines, "Jordan").events
    assert [e.utterance_id for e in events] == ["m1-1"]
    assert "manager" not in (events[0].title + events[0].tag).lower()


def test_a_name_from_the_model_is_used_before_the_keywords():
    lines = said(["We did the office thing for the symposium.", "I felt unhappy."])
    lines[0].items = [
        ContextItem(
            id="ctx",
            kind="situation",
            value="office thing for the symposium",
            subject="unknown",
            time_context="past",
            source_span="the office thing for the symposium",
            origin="model",
        )
    ]
    (event,) = tell(lines, "Jordan").events
    assert (event.title, event.from_utterance_id) == ("Office thing for the symposium", "m0-0")
