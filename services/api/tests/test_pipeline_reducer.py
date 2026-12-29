from app.pipeline.reducer import StreamReducer
from app.providers import Phrase


def make(role: str = "client") -> StreamReducer:
    return StreamReducer("ses", "str", role, "Jordan", "iris5", 10_000)  # type: ignore[arg-type]


def p(key: str, text: str, status: str = "tentative", closes: bool = False) -> Phrase:
    start = int(key.rpartition(":")[2]) * 1000
    return Phrase(key, text, start, start + 900, status, closes)  # type: ignore[arg-type]


def test_a_growing_phrase_is_one_line_with_rising_revisions():
    reducer = make()
    lines = [
        reducer.apply([p("a:0", "Today I")]),
        reducer.apply([p("a:0", "Today I felt relieved.", "finalizing")]),
        reducer.apply([p("a:0", "Today I felt relieved.", "final", True)]),
    ]
    assert [[t.state for t in change] for change in lines] == [
        ["provisional"],
        ["finalizing"],
        ["settled"],
    ]
    assert [change[0].revision for change in lines] == [1, 2, 3]
    assert len({change[0].utterance_id for change in lines}) == 1
    assert lines[0][0].t_start_ms == 10_000 and lines[0][0].source_language == "ase"
    assert lines[2][0].verification == "unreviewed"


def test_a_repeated_snapshot_changes_nothing():
    reducer = make()
    snapshot = [p("a:0", "Hello there")]
    assert reducer.apply(snapshot) and reducer.apply(snapshot) == []


def test_locked_fragments_wait_for_the_whole_sentence():
    reducer = make()
    [line] = reducer.apply([p("a:0", "I felt", "final"), p("a:1", "excluded when")])
    assert (line.text, line.state) == ("I felt excluded when", "provisional")
    [line] = reducer.apply([p("a:0", "I felt", "final"), p("a:1", "excluded there", "final")])
    assert line.state == "finalizing"
    done = [p("a:0", "I felt", "final"), p("a:1", "excluded there", "final", True)]
    [line] = reducer.apply(done)
    assert (line.text, line.state) == ("I felt excluded there", "settled")


def test_sentences_in_one_item_become_separate_lines():
    reducer = make()
    reducer.apply([p("a:0", "I was late."), p("a:1", "They")])
    changed = reducer.apply([p("a:0", "I was late.", "final"), p("a:1", "They waited")])
    assert [(t.text, t.state) for t in changed] == [
        ("I was late.", "settled"),
        ("They waited", "provisional"),
    ]
    assert changed[0].utterance_id != changed[1].utterance_id


def test_settled_text_never_changes_again():
    reducer = make()
    reducer.apply([p("a:0", "I was late.", "final", True)])
    assert reducer.apply([p("a:0", "I was")]) == []
    assert reducer.apply([p("a:0", "I was early.", "final", True)]) == []


def test_words_the_provider_withdraws_are_retracted():
    reducer = make()
    settled, first = reducer.apply([p("a:0", "Done.", "final"), p("a:1", "Hm")])
    [gone] = reducer.apply([p("a:0", "Done.", "final")])
    assert settled.state == "settled"
    assert (gone.utterance_id, gone.state) == (first.utterance_id, "retracted")


def test_the_next_item_settles_a_locked_unclosed_one():
    reducer = make()
    reducer.apply([p("a:0", "See you", "final")])
    changed = reducer.apply([p("b:0", "And")])
    assert [(t.text, t.state) for t in changed] == [("See you", "settled"), ("And", "provisional")]


def test_close_settles_locked_words_and_withdraws_the_rest():
    reducer = make()
    reducer.apply([p("a:0", "See you", "final")])
    assert [t.state for t in reducer.close()] == ["settled"]
    reducer = make("therapist")
    [line] = reducer.apply([p("a:0", "What wou")])
    assert line.source_language == "en"
    assert [t.state for t in reducer.close()] == ["retracted"]
    assert reducer.close() == []


def test_long_unpunctuated_signing_still_settles():
    reducer = make()
    phrases = [p(f"a:{i}", "one two three four five six", "final") for i in range(11)]
    settled = [t for t in reducer.apply(phrases) if t.state == "settled"]
    assert len(settled) == 1 and len(settled[0].text.split()) == 60


def test_a_low_score_reaches_captions_that_had_already_settled():
    reducer = make()
    [line] = reducer.apply([p("a:0", "I felt hopeless.", "final")])
    assert line.state == "settled" and not line.unsure and not reducer.doubted
    [late] = reducer.apply(
        [
            Phrase("a:0", "I felt hopeless.", 0, 900, "final", unsure=True),
            Phrase("a:1", "It rained.", 1000, 1900, "final", closes=True, unsure=True),
        ]
    )
    assert late.unsure and reducer.doubted == {line.utterance_id}
