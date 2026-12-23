"""Curated words for the rules engine and for ranking. Open labels: the client's word is kept."""

import re

UNPLEASANT = """
afraid agitated alienated alone angry annoyed anxious ashamed awkward betrayed bitter burdened
crushed dejected depressed desperate devastated disappointed discouraged disconnected disgusted
dismissed disrespected distressed down drained dread embarrassed empty enraged envious excluded
exhausted exposed frightened frustrated furious gloomy guilty heartbroken helpless hopeless
horrible humiliated hurt ignored impatient inadequate insecure invisible irritated isolated
jealous judged lonely lost mad miserable misunderstood nervous numb offended outraged overlooked
overwhelmed panicked panicky powerless pressured regretful rejected resentful restless sad scared
self-conscious shocked small stressed stuck tense terrible terrified threatened tired torn
trapped troubled uncomfortable uneasy unheard unhappy unimportant unprepared unsafe unseen
unsupported unwanted unwelcome upset useless vulnerable weary worried worthless
""".split()
PLEASANT = """
accepted appreciated amused brave calm capable comfortable confident connected content
delighted eager elated empowered encouraged energized enthusiastic excited fulfilled glad
grateful happy heard hopeful included inspired joyful loved motivated optimistic peaceful pleased
proud reassured refreshed relaxed relieved respected safe satisfied secure seen strong supported
thankful thrilled trusted understood valued welcome welcomed
""".split()
MIXED = """
ambivalent bored conflicted confused curious distracted emotional indifferent puzzled sensitive
surprised uncertain unsure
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
    "on edge": -1,
    "out of place": -1,
    "at ease": 1,
    "at peace": 1,
}
# Ordinary words that name a feeling only right after "feel": "I was good at chess" does not.
FEEL_ONLY = {"good": 1, "great": 1, "okay": 1, "ok": 1, "fine": 1, "better": 1, "bad": -1}
FEEL_ONLY |= {"awful": -1, "worse": -1, "weird": -1, "off": -1, "sorry": -1}
# After "was" these usually describe events or places, not how someone felt.
BE_AMBIGUOUS = {
    *"small lost stuck down empty heard seen strong safe welcome secure included excluded".split(),
    *"rejected dismissed ignored overlooked judged loved mad exposed".split(),
    *"accepted understood trusted supported shocked connected disconnected distracted".split(),
    *("left out", "shut out", "let down"),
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
    dict.fromkeys(UNPLEASANT, -1)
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
grandpa family child children kid kids baby teacher professor classmate student students doctor
nurse therapist neighbor neighbour roommate landlord person people man woman guy girl boy group
staff everyone everybody someone somebody anyone anybody nobody
""".split()
)
PEOPLE |= {f"{p}s" for p in list(PEOPLE)}

# topic -> (words that settle it alone, words that need company)
TOPICS: dict[str, tuple[set[str], set[str]]] = {
    "Workplace communication": (
        set(
            "colleague coworker co-worker boss manager supervisor teammate meeting workplace "
            "office standup slide slides job".split()
        ),
        set("work team interpreter material materials present caption email project".split()),
    ),
    "School": (
        set(
            "school class classroom classmate professor teacher homework lecture college "
            "university exam campus".split()
        ),
        set("study grade note notes student course".split()),
    ),
    "Family": (
        set(
            "family sister brother mother father mom mum dad parent parents son daughter wife "
            "husband aunt uncle cousin grandmother grandfather".split()
        ),
        set("home dinner holiday child children".split()),
    ),
    "Friendships": (set("friend friends friendship roommate".split()), set("hangout chat".split())),
    "Health appointments": (
        set("doctor hospital clinic nurse dentist pharmacy".split()),
        set("appointment medicine prescription".split()),
    ),
    "Travel": (
        set("vacation trip travel flight airport hotel".split()),
        set("beach coast passport".split()),
    ),
    "Housing": (set("landlord apartment rent lease".split()), set("move neighbor house".split())),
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
go going know
""".split()
)

_WORD = re.compile(r"[a-z]+(?:['’-][a-z]+)*", re.I)


def words(text: str) -> list[str]:
    return [w.lower().replace("’", "'") for w in _WORD.findall(text)]


def stem(word: str) -> str:
    """Light suffix stripping: enough to join meeting/meetings and attend/attending."""
    word = word.removesuffix("'s")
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
        found = {stem(w) for w in words(source)}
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
