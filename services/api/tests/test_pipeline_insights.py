"""Insights count what was said, keep the lines behind each count, and never claim a cause."""

from app.models.contracts import Want
from app.pipeline import insights
from app.pipeline.story import tell
from tests.test_pipeline_threads import said


def _read(*meetings, **decided):
    lines = said(*meetings)
    return lines, tell(lines, "Jordan", **decided)


def test_a_theme_counts_visits_not_lines():
    lines, story = _read(
        ["The interpreter was late.", "I felt excluded.", "I felt angry."],
        ["The interpreter was ill.", "I felt sad."],
        ["There was no interpreter.", "I felt worried."],
        ["The interpreter stood beside the screen.", "I felt relieved."],
    )
    theme = next(t for t in insights.themes(lines, story) if t.label == "Interpreter")
    assert (theme.unpleasant, theme.pleasant, theme.visits) == (3, 1, 4)
    assert insights.around([theme]) == "Interpreter came up mostly with unpleasant feelings."


def test_the_nearest_line_says_what_a_feeling_is_about():
    lines, story = _read(
        ["The meeting was long.", "My sister called.", "I felt happy."],
        ["The meeting was long.", "I felt happy with my sister."],
    )
    (theme,) = insights.themes(lines, story)
    assert (theme.label, theme.visits) == ("Sister", 2)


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


def test_a_call_says_which_way_it_is_going_only_when_the_counts_do():
    say = insights.moving_now
    assert say([]) == ""
    assert say([-1, 1, 1]).startswith("Too early")
    assert say([-1, -1, 1, 1]) == (
        "Turning more pleasant: 0 of the last 2 feelings were unpleasant, 2 of the first 2."
    )
    assert say([1, 1, -1, -1]).startswith("Turning more unpleasant")
    assert say([-1, 1, -1, 1]).startswith("Pleasant and unpleasant feelings about equally")
    assert say([-1, -1, 1, -1, -1]) == "Mostly unpleasant so far: 4 of 5 feelings."


def test_visits_are_clocks_whose_events_share_a_theme():
    lines, story = _read(
        ["My sister called me late.", "I felt sad."],
        ["The bus was late.", "I felt angry because my sister left."],
    )
    first, second = insights.clocks(lines, story)
    (sad,), (angry,) = first.events, second.events
    assert (sad.title, sad.direction, sad.themes) == ("My sister called me late", -1, ["sister"])
    # From the line that names it, to the end of the feeling.
    assert (sad.from_ms, sad.to_ms, first.to_ms) == (0, 66_000, 66_000)
    assert (angry.feeling, angry.themes) == ("Angry", ["sister"])


def test_a_part_of_a_call_is_linked_to_the_same_matter_in_earlier_visits_only():
    lines, story = _read(
        ["My sister called me late.", "I felt sad."],
        ["My sister came to dinner.", "I felt happy."],
        ["My sister wrote.", "I felt calm.", "Then the dog barked at us.", "I felt scared."],
    )
    before, now = lines[:4], lines[4:]
    found = insights.came_up_before(now, before, story)
    links = found[now[1].utterance_id]
    assert [(link.label, link.title, link.feeling) for link in links] == [
        ("Sister", "My sister came to dinner", "Happy"),
        ("Sister", "My sister called me late", "Sad"),
    ]
    assert insights.came_up_before(now, [], story) == {}


def test_a_want_is_raised_by_its_matter_and_only_by_the_signer():
    lines = said(
        ["I want a voice in the meeting.", "I want to visit my sister."],
        ["The meeting went well.", "How is your sister?"],
    )
    lines[3].speaker = "therapist"
    wants = [Want(utterance_id=line.utterance_id, title="x") for line in lines[:2]]
    found = insights.raised(lines[2:], lines[:2], wants)
    assert found == {lines[0].utterance_id: "Meeting"}


async def test_only_the_therapist_gets_insights_and_the_call_itself_can_be_left_out(demo):
    path = f"/clients/{demo.client_id}/insights"
    assert (await demo.client.get(path)).status_code == 403
    assert (await demo.therapist.get("/clients/cli_missing/insights")).status_code == 404
    found = (await demo.therapist.get(path)).json()
    assert len(found["visits"]) > 1 and found["progress"]
    for theme in found["themes"]:
        own = [c for c in found["clocks"] if any(theme["key"] in e["themes"] for e in c["events"])]
        assert theme["visits"] <= len(own) <= len(found["visits"])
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
