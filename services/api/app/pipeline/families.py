"""Which feeling words belong together.

The groups follow the categories of GoEmotions (Demszky et al., 2020) and its Ekman-style grouping,
split where a therapist would want the difference: being left out and being tired are their own
groups here, because Ekman's "sadness" would swallow both. This groups words the person already
said. It never decides what somebody feels.
"""

from app.pipeline.lexicon import stem

# id -> (label, direction, words)
FAMILIES: dict[str, tuple[str, int, str]] = {
    "fear": (
        "Worried or afraid",
        -1,
        "afraid anxious dread frightened frightens insecure nervous panicked panicky scared scares "
        "tense terrified terrifies threatened uneasy unsafe vulnerable worried worries exposed "
        "shaken "
        "anxiety fear panic unprepared shocked|on edge",
    ),
    "anger": (
        "Angry or frustrated",
        -1,
        "agitated angry angers angered annoyed annoys bitter bothers bothered disgusted enraged "
        "insulted cheated "
        "envious frustrated frustrates furious impatient irritated irritates jealous mad offended "
        "outraged resentful restless anger frustration|fed up|sick of|sick and tired",
    ),
    "sad": (
        "Sad or hurt",
        -1,
        "betrayed crushed dejected depressed desperate devastated disappointed disappoints "
        "discouraged discourages distressed down empty gloomy gutted heartbroken helpless hopeless "
        "horrible hurt miserable numb powerless sad saddens saddened stuck terrible torn trapped "
        "troubled unhappy upset upsets sadness grief bad awful worse|let down",
    ),
    "left_out": (
        "Left out or unseen",
        -1,
        "alienated alone disconnected dismissed disrespected excluded ignored invisible isolated "
        "judged lonely lost misunderstood overlooked rejected small unheard unimportant unseen "
        "unsupported unwanted unwelcome loneliness|left out|shut out|out of place",
    ),
    "shame": (
        "Ashamed or embarrassed",
        -1,
        "ashamed awkward embarrassed embarrasses foolish guilty humiliated humiliates inadequate "
        "regretful self-conscious sorry stupid useless worthless shame guilt",
    ),
    "tired": (
        "Tired or stressed",
        -1,
        "burdened drained exhausted off overwhelmed overwhelms pressured stressed stresses tired "
        "uncomfortable weary weird|burned out|burnt out|stressed out|worn out",
    ),
    "unsure": (
        "Unsure or surprised",
        0,
        "ambivalent bored conflicted confused confuses curious distracted emotional indifferent "
        "puzzled sensitive surprised surprises speechless uncertain unsure",
    ),
    "calm": (
        "Calm or relieved",
        1,
        "better calm comfortable content fine ok okay peaceful reassured refreshed relaxed "
        "relieved safe secure relief|at ease|at peace",
    ),
    "joy": (
        "Happy or hopeful",
        1,
        "amused delighted delights eager elated encouraged energized enthusiastic excited excites "
        "fulfilled glad good great happy hopeful inspired joyful motivated optimistic pleased "
        "pleases satisfied thrilled thrills hope joy",
    ),
    "belonging": (
        "Included or supported",
        1,
        "accepted appreciated connected grateful heard included loved respected seen supported "
        "thankful trusted understood valued welcome welcomed gratitude touched",
    ),
    "pride": (
        "Proud or confident",
        1,
        "brave capable confident empowered proud strong pride useful powerful smart",
    ),
}

_FAMILY_OF: dict[str, str] = {}
for _id, _family in FAMILIES.items():
    _single, *_phrases = _family[2].split("|")
    _FAMILY_OF |= dict.fromkeys([*_single.split(), *_phrases], _id)
_BY_STEM = {stem(word): family for word, family in _FAMILY_OF.items() if " " not in word}


def family_of(feeling: str) -> str | None:
    word = feeling.lower().strip()
    return _FAMILY_OF.get(word) or _BY_STEM.get(stem(word))
