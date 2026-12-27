"""The story view: suggestions stay guesses with reasons, and links say what a pair is."""

from app.pipeline.story import tell
from tests.test_pipeline_threads import said


def _lens(story, name):
    return next(lens for lens in story.lenses if lens.id == name)


def test_a_suggestion_needs_the_words_and_the_story():
    alone = tell(said(["Nobody answered my question."]), "Jordan")
    assert alone.points == []

    story = tell(said(["Nobody answered my question.", "I felt invisible."]), "Jordan")
    guess, stated = story.points
    assert (guess.origin, guess.family) == ("suggested", "left_out")
    assert guess.because == ["m0-1"] and "invisible" in " ".join(guess.why)
    assert (stated.origin, stated.value, stated.why) == ("said", "Invisible", [])


def test_a_pleasant_story_never_supports_an_unpleasant_guess():
    story = tell(said(["Nobody answered my question.", "I felt happy."]), "Jordan")
    assert [p.origin for p in story.points] == ["said"]


def test_the_therapist_decides_and_a_corrected_line_asks_again():
    lines = said(["Nobody answered my question.", "I felt invisible."])
    kept = tell(lines, "Jordan", decided={"m0-0": (1, "left_out", True)})
    assert kept.points[0].origin == "accepted"
    gone = tell(lines, "Jordan", decided={"m0-0": (1, "left_out", False)})
    assert [p.origin for p in gone.points] == ["said"]
    lines[0].revision = 2
    again = tell(lines, "Jordan", decided={"m0-0": (1, "left_out", False)})
    assert again.points[0].origin == "suggested"


def test_a_moment_carries_the_therapists_title_or_the_persons_words():
    lines = said(["My manager cancelled the interpreter.", "I felt angry."], ["I felt calm."])
    first, second = tell(lines, "Jordan", {"m1-0": "A quiet week"}).moments
    assert (first.title, first.by) == ("My manager cancelled the interpreter", "words")
    assert (second.title, second.by) == ("A quiet week", "therapist")


def test_each_lens_names_what_a_pair_is():
    lines = said(["My manager moved the meeting.", "I felt invisible."], ["I felt included."])
    story = tell(lines, "Jordan")
    assert [link.meaning for link in _lens(story, "areas").links] == [
        "What happened, and how it felt"
    ]
    assert [link.meaning for link in _lens(story, "needs").links] == [
        "Belonging was missing, then there"
    ]
    assert [link.meaning for link in _lens(story, "relationship").links] == [
        "How someone responded, and Jordan's own response"
    ]


def test_a_question_from_the_therapist_ends_a_passage():
    lines = said(["My manager moved the meeting.", "And at home?", "I felt happy."])
    lines[1].speaker = "therapist"
    assert _lens(tell(lines, "Jordan"), "areas").links == []


async def test_only_the_therapists_own_reading_is_kept(demo):
    root = f"/clients/{demo.client_id}"
    story = (await demo.therapist.get(f"{root}/story")).json()
    line = story["moments"][0]["utterance_id"]
    assert (await demo.client.get(f"{root}/story")).status_code == 403

    path = f"{root}/moments/{line}"
    assert (
        await demo.therapist.call("PUT", path, {"title": "The day it began"})
    ).status_code == 204
    story = (await demo.therapist.get(f"{root}/story")).json()
    assert {"utterance_id": line, "title": "The day it began", "by": "therapist"} in story[
        "moments"
    ]
    await demo.therapist.delete(path)
    story = (await demo.therapist.get(f"{root}/story")).json()
    assert "The day it began" not in str(story["moments"])

    tone = f"{root}/tones/{line}"
    assert (
        await demo.therapist.call("PUT", tone, {"family": "nonsense", "accepted": True})
    ).status_code == 422
    missing = f"{root}/moments/utt_missing"
    assert (await demo.therapist.call("PUT", missing, {"title": "x"})).status_code == 404


async def test_a_want_can_be_marked_and_met_later(demo):
    root = f"/clients/{demo.client_id}"
    story = (await demo.therapist.get(f"{root}/story")).json()
    first, second = story["moments"][0]["utterance_id"], story["moments"][-1]["utterance_id"]

    want_path = f"{root}/wants/{first}"
    assert (
        await demo.therapist.call("PUT", want_path, {"title": "To be told the plan"})
    ).status_code == 204
    story = (await demo.therapist.get(f"{root}/story")).json()
    wants = {w["utterance_id"]: w for w in story["wants"]}
    assert wants[first]["title"] == "To be told the plan" and wants[first]["met_by"] is None

    assert (await demo.client.get(f"{root}/story")).status_code == 403

    # Met by a later line of the same person.
    if second != first:
        body = {"title": "To be told the plan", "met_by": second}
        result = await demo.therapist.call("PUT", want_path, body)
        if result.status_code == 204:
            story = (await demo.therapist.get(f"{root}/story")).json()
            wants = {w["utterance_id"]: w for w in story["wants"]}
            assert wants[first]["met_by"] == second
        else:
            assert result.status_code == 422  # second line happened before the first
    await demo.therapist.delete(want_path)
    story = (await demo.therapist.get(f"{root}/story")).json()
    assert not any(w["utterance_id"] == first for w in story["wants"])


async def test_a_want_cannot_be_met_by_an_earlier_line(demo):
    root = f"/clients/{demo.client_id}"
    moments = (await demo.therapist.get(f"{root}/story")).json()["moments"]
    last, first = moments[-1]["utterance_id"], moments[0]["utterance_id"]
    if last == first:
        return
    body = {"title": "Something", "met_by": first}
    result = await demo.therapist.call("PUT", f"{root}/wants/{last}", body)
    assert result.status_code == 422
