"""Curated words for the rules engine and for ranking. Open labels: the client's word is kept."""

import re

UNPLEASANT = """
afraid agitated alienated alone angry annoyed anxious ashamed awkward betrayed bitter burdened
crushed dejected depressed desperate devastated disappointed discouraged disconnected disgusted
gutted dismissed disrespected distressed down drained dread embarrassed empty enraged envious
excluded exhausted exposed frightened frustrated furious gloomy guilty heartbroken helpless hopeless
horrible humiliated hurt ignored impatient inadequate insecure invisible irritated isolated
jealous judged lonely lost mad miserable misunderstood nervous numb offended outraged overlooked
overwhelmed panicked panicky powerless pressured regretful rejected resentful restless sad scared
self-conscious shocked small stressed stuck tense terrible terrified threatened tired torn
trapped troubled uncomfortable uneasy unheard unhappy unimportant unprepared unsafe unseen
unsupported unwanted unwelcome upset useless vulnerable weary worried worthless
insulted cheated shaken
""".split()
PLEASANT = """
accepted appreciated amused brave calm capable comfortable confident connected content
delighted eager elated empowered encouraged energized enthusiastic excited fulfilled glad
grateful happy heard hopeful included inspired joyful loved motivated optimistic peaceful pleased
proud reassured refreshed relaxed relieved respected safe satisfied secure seen strong supported
thankful thrilled trusted understood valued welcome welcomed touched useful powerful smart
""".split()
MIXED = """
ambivalent bored conflicted confused curious distracted emotional indifferent puzzled sensitive
surprised uncertain unsure speechless
""".split()
PHRASES = {
    "left out": -1,
    "shut out": -1,
    "let down": -1,
    "burned out": -1,
    "burnt out": -1,
    "stressed out": -1,
    "worn out": -1,
    "fed up": -1,
    "sick of": -1,
    "sick and tired": -1,
    "on edge": -1,
    "out of place": -1,
    "at ease": 1,
    "at peace": 1,
}
# Ordinary words that name a feeling only right after "feel": "I was good at chess" does not.
FEEL_ONLY = {"good": 1, "great": 1, "okay": 1, "ok": 1, "fine": 1, "better": 1, "bad": -1}
FEEL_ONLY |= {"awful": -1, "worse": -1, "weird": -1, "off": -1, "sorry": -1}
FEEL_ONLY |= {"stupid": -1, "foolish": -1}
# After "was" these usually describe events or places, not how someone felt.
BE_AMBIGUOUS = {
    *"small lost stuck down empty heard seen strong safe welcome secure included excluded".split(),
    *"rejected dismissed ignored overlooked judged loved mad exposed".split(),
    *"accepted understood trusted supported shocked connected disconnected distracted".split(),
    *"touched useful powerful shaken".split(),
    *("left out", "shut out", "let down"),
}
# "It frightened me", "that worries me": the narrator is the object. The base forms are left out
# because "to scare me" and "did it upset me" do not state that anything was felt.
EXPERIENCED = {
    form: sign
    for sign, forms in (
        (
            -1,
            "angers angered annoys annoyed bothers bothered disappoints disappointed discourages "
            "discouraged embarrasses embarrassed frightens frightened frustrates frustrated "
            "humiliates humiliated irritates irritated overwhelms overwhelmed saddens saddened "
            "scares scared stresses stressed terrifies terrified upsets upset worries worried",
        ),
        (0, "confuses confused surprises surprised"),
        (1, "delights delighted excites excited pleases pleased thrills thrilled"),
    )
    for form in forms.split()
}
NOUNS = {
    "relief": ("Relief", 1),
    "joy": ("Joy", 1),
    "pride": ("Pride", 1),
    "hope": ("Hope", 1),
    "gratitude": ("Gratitude", 1),
    "anger": ("Anger", -1),
    "anxiety": ("Anxiety", -1),
    "sadness": ("Sadness", -1),
    "shame": ("Shame", -1),
    "guilt": ("Guilt", -1),
    "fear": ("Fear", -1),
    "frustration": ("Frustration", -1),
    "grief": ("Grief", -1),
    "loneliness": ("Loneliness", -1),
    "panic": ("Panic", -1),
    "dread": ("Dread", -1),
}

DIRECTION: dict[str, int] = (
    EXPERIENCED
    | dict.fromkeys(UNPLEASANT, -1)
    | dict.fromkeys(PLEASANT, 1)
    | dict.fromkeys(MIXED, 0)
    | PHRASES
    | FEEL_ONLY
    | {noun: sign for noun, (_, sign) in NOUNS.items()}
)

PEOPLE = set(
    """
colleague coworker co-worker boss manager supervisor lead teammate team director interpreter
client customer friend sister brother mother father mom mum dad parent parents son daughter wife
husband partner spouse girlfriend boyfriend aunt uncle cousin grandmother grandfather grandma
grandpa niece nephew sibling siblings relative family child children kid kids baby
teacher professor classmate student students doctor nurse therapist neighbor neighbour roommate
landlord person people man woman guy girl boy group
staff everyone everybody someone somebody anyone anybody nobody
""".split()
)
PEOPLE |= {f"{p}s" for p in list(PEOPLE)}

# topic -> (words that settle it alone, words that need company)
TOPICS: dict[str, tuple[set[str], set[str]]] = {
    "Workplace communication": (
        set(
            "colleague coworker co-worker boss manager supervisor teammate meeting workplace "
            "office standup slide slides job employer career promotion payroll rota hr".split()
        ),
        set(
            "work team interpreter material materials present presentation caption email "
            "project training schedule shift review lunch".split()
        ),
    ),
    "School": (
        set(
            "school class classroom classmate professor teacher homework lecture college "
            "university exam campus tutor lesson coursework semester".split()
        ),
        set("study grade note notes student course project group".split()),
    ),
    "Family": (
        set(
            "family sister brother mother father mom mum dad parent parents son daughter wife "
            "husband aunt uncle cousin grandmother grandfather grandma grandpa grandparent niece "
            "nephew sibling".split()
        ),
        set("home dinner holiday child children".split()),
    ),
    "Friendships": (set("friend friends friendship roommate".split()), set("hangout chat".split())),
    "Health appointments": (
        set(
            "doctor hospital clinic nurse dentist pharmacy surgeon surgery audiologist medication "
            "physiotherapy vaccine".split()
        ),
        set("appointment medicine prescription operation tablet needle scan blood pain".split()),
    ),
    "Travel": (
        set("vacation trip travel flight airport hotel airline luggage suitcase".split()),
        set("beach coast passport train platform gate station journey".split()),
    ),
    "Housing": (
        set("landlord apartment rent lease tenant mortgage".split()),
        set("move neighbor neighbour house kitchen bedroom heating boiler leak".split()),
    ),
}

# Words that settle a topic only in a phrase: "the flat" is a home, "a flat tyre" is not.
TOPIC_PHRASES = {
    re.compile(r"\b(?:at|about|from|after|before) work\b(?! out)"): "workplace",
    re.compile(r"\b(?:my|the|a|this|our)(?: \w+)? flat\b(?! (?:ty|ti|bat|scr))"): "apartment",
    # By its stem alone, "plane" would be "plan".
    re.compile(r"\b(?:air|aero)?planes?\b"): "flight",
}

# Small groups that mean the same thing for finding records. Keys are arbitrary.
CONCEPTS: dict[str, set[str]] = {
    "excluded": {"excluded", "exclude", "isolated", "invisible", "ignored", "overlooked"},
    "worried": {"worried", "worry", "anxious", "nervous", "uneasy"},
    "sad": {"sad", "unhappy", "down", "miserable"},
    "angry": {"angry", "furious", "mad", "annoyed", "irritated"},
    "glad": {"happy", "glad", "pleased", "delighted"},
    "relieved": {"relieved", "relief", "reassured"},
    "meeting": {"meeting", "meetings", "standup", "conference"},
    "slides": {"slide", "slides", "material", "materials", "handout", "handouts", "notes"},
    "stopped": {"stopped", "stop", "quit", "skipped", "skip", "avoided", "avoid"},
    "trip": {"trip", "vacation", "travel", "holiday"},
    "sleep": {"sleep", "slept", "sleeping", "insomnia"},
    "see": {"see", "seeing", "saw", "watch", "watching", "view"},
    "colleague": {"colleague", "colleagues", "coworker", "coworkers", "teammate"},
    "family": {"family", "sister", "brother", "mother", "father", "parents", "mom", "dad"},
    "plan": {"plan", "plans", "planning"},
    "late": {"late", "delayed"},
    "captions": {"captions", "captioning", "captioned", "subtitles"},
    "clinic": {"hospital", "clinic", "surgery"},
    "exam": {"exam", "test", "quiz"},
    "phone": {"phone", "telephone", "ring", "rang", "call", "calls"},
    "boss": {"boss", "manager", "supervisor"},
    "exercise": {"exercise", "exercising", "run", "running", "ran", "gym"},
    "argue": {"argue", "argued", "argument", "fight", "fought", "quarrel"},
    "private": {"private", "secret", "secrets", "confidential"},
    "money": {"money", "afford", "pay", "paying", "bills", "debt"},
}
CONCEPT_PHRASES = {"left out": "excluded", "shut out": "excluded", "out of place": "excluded"}

STOPWORDS = set(
    """
a an the and or but so because if when while then than that this these those there here it its
i i'm i've i'd i'll me my mine myself we us our you your he him his she her they them their who
what which where why how is am are was were be been being do does did done have has had having
will would can could should may might must not no nor n't to of in on at by for from with about
into over under up down out off again once all any both each few more most other some such only
own same too very just also as before after during until through ever never feel felt feeling
feels get got really didn't don't doesn't wasn't weren't isn't couldn't can't won't time today
yesterday now thing things something lot much many make made say said tell told one ago week went
go going know everyone everybody people back next last first new still like want wanted week weeks
month months day days year years two three
""".split()
)

# A line that only keeps the conversation going has nothing to look up.
_ACKNOWLEDGED = re.compile(
    r"\s*(?:\b(?:yes|yeah|no|ok|okay|sure|right|fine|good|great|thanks|thank you|please|sorry"
    r"|hello|hi|bye|i (?:see|understand|know|agree))\b[\s,.!]*)+",
    re.I,
)
# Nouns that only look like a form of a verb: a meeting is not "can we meet".
_ING_NOUNS = set("meeting training wedding evening morning building".split())

_WORD = re.compile(r"[a-z]+(?:['’-][a-z]+)*", re.I)


def words(text: str) -> list[str]:
    return [w.lower().replace("’", "'") for w in _WORD.findall(text)]


def stem(word: str) -> str:
    """Light suffix stripping: enough to join meeting/meetings and attend/attending."""
    word = word.removesuffix("'s")
    if word.removesuffix("s") in _ING_NOUNS:
        return word.removesuffix("s")
    for suffix, minimum in (("ings", 4), ("ing", 4), ("ies", 3), ("ied", 3), ("ed", 4), ("es", 4)):
        if word.endswith(suffix) and len(word) - len(suffix) >= minimum:
            root = word[: -len(suffix)]
            if suffix in ("ies", "ied"):
                return root + "y"
            if len(root) > 4 and root[-1] == root[-2] and root[-1] not in "ls":
                root = root[:-1]
            return root.removesuffix("e")
    if word.endswith("s") and not word.endswith("ss") and len(word) > 3:
        word = word[:-1]
    return word.removesuffix("e") if len(word) > 4 else word


_CONCEPT_OF = {stem(word): name for name, group in CONCEPTS.items() for word in group}


def concepts(text: str) -> dict[str, str]:
    """Ranking keys of a text -> the surface words that produced them."""
    if _ACKNOWLEDGED.fullmatch(text):
        return {}
    lowered = " ".join(words(text))
    found: dict[str, str] = {}
    for phrase, name in CONCEPT_PHRASES.items():
        if re.search(rf"\b{phrase}\b", lowered):
            found[f"={name}"] = phrase
            lowered = re.sub(rf"\b{phrase}\b", " ", lowered)
    for word in lowered.split():
        if word in STOPWORDS or len(word) < 3:
            continue
        root = stem(word)
        key = f"={_CONCEPT_OF[root]}" if root in _CONCEPT_OF else root
        found.setdefault(key, word)
    return found


_TOPIC_STEMS = [
    (topic, ({stem(w) for w in strong}, {stem(w) for w in weak}))
    for topic, (strong, weak) in TOPICS.items()
]


def topic_of(text: str, recent: list[str] | None = None) -> str | None:
    """A stable label, or None. Earlier lines only support a hint the text itself gives."""

    def scores(source: str) -> dict[str, int]:
        plain = " ".join(words(source))
        found = {stem(w) for w in plain.split()}
        found |= {stem(word) for phrase, word in TOPIC_PHRASES.items() if phrase.search(plain)}
        return {
            t: 2 * len(found & strong) + len(found & weak) for t, (strong, weak) in _TOPIC_STEMS
        }

    own = scores(text)
    support = {t for line in recent or [] for t, score in scores(line).items() if score >= 2}
    for topic in support:
        own[topic] += bool(own[topic])
    ranked = sorted(own.items(), key=lambda kv: -kv[1])
    if ranked[0][1] < 2 or ranked[0][1] == ranked[1][1]:
        return None
    return ranked[0][0]
