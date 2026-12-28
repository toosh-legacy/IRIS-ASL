"""Insights count what was said, keep the lines behind each count, and never claim a cause."""

from app.pipeline import insights
from app.pipeline.story import tell
from tests.test_pipeline_threads import said


def _read(*meetings, **decided):
    lines = said(*meetings)
    return lines, tell(lines, "Jordan", **decided)


def test_a_theme_counts_visits_not_lines_and_shows_both_sides():
    lines, story = _read(
        ["The interpreter was late.", "I felt excluded.", "I felt angry."],
        ["The interpreter was ill.", "I felt sad."],
        ["There was no interpreter.", "I felt worried."],
        ["The interpreter stood beside the screen.", "I felt relieved."],
    )
    theme = next(t for t in insights.themes(lines, story) if t.label == "Interpreter")
    assert (theme.unpleasant, theme.pleasant, theme.visits) == (3, 1, 4)
    assert {line.direction for line in theme.lines} == {-1, 1}
    assert insights.around([theme]) == "Interpreter came up mostly with unpleasant feelings."


def test_the_nearest_line_says_what_a_feeling_is_about():
    lines, story = _read(
        ["The meeting was long.", "My sister called.", "I felt happy."],
        ["The meeting was long.", "I felt happy with my sister."],
    )
    (theme,) = insights.themes(lines, story)
    assert (theme.label, theme.visits) == ("Sister", 2)
    assert [line.before for line in theme.lines] == [None, "My sister called."]


def test_words_from_another_visit_never_reach_a_feeling():
    lines, story = _read(["My sister called."], ["I felt sad."], ["I felt sad."])
    assert insights.themes(lines, story) == []


def test_a_name_counts_once_it_comes_back_and_a_weekday_never_does():
    lines, story = _read(
        ["Then I met Theo on Friday.", "I felt happy."],
        ["Lunch with Theo again, on Friday.", "I felt calm."],
    )
    labels = {t.label for t in insights.themes(lines, story)}
    assert "Theo" in labels and "Friday" not in labels


def test_mum_and_mother_are_one_theme():
    lines, story = _read(["My mum called.", "I felt sad."], ["My mother called.", "I felt sad."])
    assert [(t.label, t.visits) for t in insights.themes(lines, story)] == [("Mother", 2)]


def test_nobody_in_particular_is_not_a_theme_and_one_visit_more_is_not_a_pattern():
    lines, story = _read(
        ["Nobody told my sister.", "I felt sad."],
        ["Nobody told my sister.", "I felt sad."],
        ["My sister called.", "I felt happy."],
    )
    found = insights.themes(lines, story)
    assert [(t.label, t.unpleasant, t.pleasant) for t in found] == [("Sister", 2, 1)]
    assert "about equally" in insights.around(found)


def test_an_open_guess_is_never_counted():
    lines, story = _read(["Nobody answered my question.", "I felt invisible."])
    assert [p.origin for p in story.points] == ["suggested", "said"]
    assert insights.visits(lines, story, {})[0].unpleasant == 1


def test_a_kind_of_feeling_has_to_return():
    lines, story = _read(["I felt ignored."], ["I felt invisible."], ["I felt happy."])
    (kind,) = insights.kinds(lines, story)
    assert (kind.label, kind.sessions) == ("Left out or unseen", ["s0", "s1"])
    assert kind.last.text == "I felt invisible."
    assert insights.returning([kind], 3) == "“Left out or unseen” keeps coming back: 2 of 3 visits."


def test_good_times_need_a_reason_or_a_step_and_no_hard_feeling():
    lines, story = _read(
        ["I felt relieved because the slides came early.", "I felt happy.", "I am glad."],
        ["I felt proud after I sent it, and I felt scared."],
        ["I told my friend.", "I felt better."],
    )
    found = [(g.text, g.before) for g in insights.good_times(lines, story)]
    assert found == [
        ("I felt better.", "I told my friend."),
        ("I felt relieved because the slides came early.", None),
    ]


def test_progress_compares_equal_spans_and_small_changes_stay_small():
    hard, good = ["I felt sad.", "I felt angry."], ["I felt happy."]
    lines, story = _read(hard, hard, good, good)
    seen = insights.visits(lines, story, {"s0": 2})
    assert seen[0].checkin == 2 and seen[1].checkin is None
    assert insights.moving(seen) == (
        "Fewer unpleasant feelings lately: 0 in the last 2 visits, 4 in the 2 before."
    )
    assert insights.moving(seen[2:]).startswith("Unpleasant feelings are about as frequent")
    assert insights.moving(seen[:1]).startswith("One visit so far")
    assert insights.moving([]) == ""


async def test_only_the_therapist_gets_insights_and_the_call_itself_can_be_left_out(demo):
    path = f"/clients/{demo.client_id}/insights"
    assert (await demo.client.get(path)).status_code == 403
    assert (await demo.therapist.get("/clients/cli_missing/insights")).status_code == 404
    found = (await demo.therapist.get(path)).json()
    assert len(found["visits"]) > 1 and found["progress"]
    for theme in found["themes"]:
        assert theme["lines"] and theme["visits"] <= len(found["visits"])
    left = found["visits"][-1]["session_id"]
    fewer = (await demo.therapist.get(f"{path}?without={left}")).json()
    assert [v["session_id"] for v in fewer["visits"]] == [
        v["session_id"] for v in found["visits"][:-1]
    ]


async def test_a_withdrawn_memory_leaves_the_insights(demo):
    path = f"/clients/{demo.client_id}/insights"
    session = (await demo.therapist.get(path)).json()["visits"][0]["session_id"]
    body = {"scopes": {"memory_retrieval": False}}
    assert (await demo.client.call("POST", f"/sessions/{session}/consent", body)).status_code == 200
    after = (await demo.therapist.get(path)).json()
    assert session not in str(after)
