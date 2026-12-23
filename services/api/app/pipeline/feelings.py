"""Finds explicitly stated feelings and decides who states them, when, and whether they count.

Works on words, not on tone: a feeling is accepted only when the narrator says "I felt ...",
"it made me ..." or similar. Everything doubtful is reported as a reason to ask, not guessed.
"""

import re
from dataclasses import dataclass, replace
from typing import Literal

from app.models.contracts import TimeContext
from app.pipeline.lexicon import BE_AMBIGUOUS, DIRECTION, EXPERIENCED, FEEL_ONLY, NOUNS, PEOPLE

QUOTED = "Quoted or acted-out speech: it is not clear whose feeling this is."
SECOND_HAND = "This is someone else's view of the speaker's feeling."
UNSURE = "The speaker sounds unsure about this feeling."
GROUP = "The feeling is stated for a group or without saying who felt it."
EVENT_OR_FEELING = "This could describe what happened or how it felt."
NOT_LITERAL = "This may not be meant literally."
OPEN_WORDING = "A feeling may be stated in words this tool does not recognize."

Verdict = Literal["client", "other", "negated", "unclear"]


@dataclass(frozen=True)
class Feeling:
    verdict: Verdict
    label: str
    time: TimeContext
    start: int
    end: int
    reason: str | None = None


@dataclass(frozen=True)
class Token:
    word: str
    start: int
    end: int
    quoted: bool = False
    raw: str = ""


_TOKEN = re.compile(r"[A-Za-z]+(?:['’-][A-Za-z]+)*|\d+|[.,;:?!\n—–]|[\"“”]")
_IRREGULAR = {
    "can't": ["can", "not"],
    "cannot": ["can", "not"],
    "won't": ["will", "not"],
    "ain't": ["am", "not"],
    "gonna": ["going", "to"],
    "im": ["i", "am"],
    "dont": ["do", "not"],
    "didnt": ["did", "not"],
    "wasnt": ["was", "not"],
}
_ENDINGS = {"'m": "am", "'re": "are", "'ve": "have", "'ll": "will", "'d": "would"}
_S_IS = set("he she it that this there who what everyone everybody someone".split())

FEEL = {"feel", "feels", "felt", "feeling"}
BE = {"am", "is", "are", "was", "were", "be", "been", "being", "got", "get", "gets", "getting"}
BE |= {"became", "become", "becoming"}
ADVERBS = set(
    """
so very really pretty quite still also too completely totally extremely a bit little kind of sort
rather more less just only now both even always often sometimes usually honestly suddenly quickly
incredibly especially truly almost all nearly then once again seldom lot sense tiny touch the
some mostly currently already simply most lately super genuinely deeply actually not never no longer
""".split()
)
AUX = set(
    """
have has had will would could can may might should do does did not never no longer going to be
been being am is are was were started starting began begin start ended up kept keep used stopped
stop help
""".split()
)
WANTING = set(
    "try tried trying want wanted wants hope hoped wish wished pretend pretended need needed "
    "supposed expected like seem seemed look looked".split()
)
CAUSES = set("made make makes making left leaves leave leaving kept keeps got gets has had".split())
SAYING = set(
    "say says said tell tells told think thinks thought believe believes believed assume assumes "
    "assumed claim claims claimed guess guessed insist insisted decided figured write writes wrote "
    "written sign signs signed reply replies replied mention mentions mentioned shout shouted text "
    "texted email emailed explain explained answer answered".split()
)
BOUNDARY = set(", ; : — – and but or then because so although though while when that plus".split())
OBJECTS = {"me": "client", "him": "other", "her": "other", "them": "other", "us": "group"}
SUBJECTS = {"i": "client", "he": "other", "she": "other", "they": "other", "we": "group"}
# A second adjective after a longer phrase is the narrator's only when it has its own reason:
# "happy to see them and sad that they left", but not "happy to see him healthy and calm".
OWN_REASON = {"that", "about", "because", "when", "by"}
BARELY = {"hardly", "barely", "scarcely", "rarely", "seldom"}
CLAUSE = {"but", "because", "so", "although", "though", "while", ";", "—", "–"}
HEDGES = re.compile(
    r"\b(maybe|perhaps|probably|possibly|might|not sure|unsure|don'?t know|i guess|i suppose"
    r"|hard to say|can'?t tell)\b"
)
SARCASM = re.compile(
    r"\b(yeah,? right|oh,? (?:sure|great|wonderful|fantastic|perfect|joy)|big surprise"
    r"|of course i was)\b|^sure,"
)
# "I'm afraid the meeting is cancelled" is a courtesy; "afraid of", "afraid to" are feelings.
AFRAID_OF = set("of to and or but because when at for about before during after again".split())
_TODAY = re.compile(
    r"\b(?:today|tonight|this (?:morning|afternoon|evening)|an hour ago|just now)\b", re.I
)
_PAST = re.compile(
    r"\b(?:yesterday|last \w+|\w+ (?:days?|weeks?|months?|years?) ago|back then|used to"
    r"|as a (?:child|kid)|when i was (?:young|little|a kid))\b",
    re.I,
)
HABIT = {"when", "whenever", "usually", "always", "often", "sometimes"}
_FEELING_SHAPE = re.compile(r"^(?:un\w+|\w+(?:ed|less|ful|ous))$")


def tokenize(text: str) -> list[Token]:
    tokens: list[Token] = []
    in_quote = False
    for m in _TOKEN.finditer(text):
        raw = m.group()
        if raw in '"“”':
            in_quote = raw == "“" or (raw == '"' and not in_quote)
            tokens.append(Token('"', *m.span(), raw=raw))
            continue
        word = raw.lower().replace("’", "'")
        parts = _IRREGULAR.get(word)
        if parts is None and word.endswith("n't"):
            parts = [word[:-3], "not"]
        if parts is None:
            for ending, full in _ENDINGS.items():
                if word.endswith(ending):
                    parts = [word[: -len(ending)], full]
        if parts is None and word.endswith("'s"):
            parts = [word[:-2], "is"] if word[:-2] in _S_IS else [word]
        for part in parts or [word]:
            tokens.append(Token(part, *m.span(), quoted=in_quote, raw=raw))
    return tokens


def sentences(tokens: list[Token]) -> list[list[Token]]:
    found: list[list[Token]] = [[]]
    for token in tokens:
        found[-1].append(token)
        if token.word in (".", "?", "!", "\n"):
            found.append([])
    return [s for s in found if any(t.word.isalpha() for t in s)]


def find_feelings(text: str) -> list[Feeling]:
    found: list[Feeling] = []
    for sentence in sentences(tokenize(text)):
        if sentence[-1].word != "?":
            found += _Sentence(text, sentence).feelings()
    return found


@dataclass
class _Head:
    subject: str  # client | other | group | none | dropped | negated
    start: int  # token index where the evidence begins
    chain: list[str]
    verb: str
    before: int  # index of the token just before the subject
    inherited: bool = False


class _Sentence:
    def __init__(self, text: str, tokens: list[Token]) -> None:
        self.text = text
        self.t = tokens
        self.lower = text[tokens[0].start : tokens[-1].end].lower().replace("’", "'")

    def feelings(self) -> list[Feeling]:
        found: list[Feeling] = []
        previous: tuple[int, _Head, bool] | None = None  # end index, head, negated
        i = 0
        while i < len(self.t):
            size = self._match(i)
            if not size:
                i += 1
                continue
            end = i + size
            head, modifiers, stop = self._head(i)
            if head is None and (felt := self._experienced(i)):
                found.append(felt)
                previous, i = None, i + 2
                continue
            negated = False
            if head is not None:
                negated = self._negated(head, modifiers, end)
            elif previous and (
                self._joined(previous[0], stop) or self._coordinated(previous[0], stop, end)
            ):
                head, negated = previous[1], previous[2]
                bridge = {t.word for t in self.t[previous[0] : i]}
                if "not" in bridge:
                    negated = True
                elif bridge & {"but", "just", "only", "more", "rather"}:
                    negated = False
            # A feeling word that belongs to nobody we know ends the list it interrupts.
            previous = (end, head, negated) if head is not None else None
            if head is not None:
                found.append(self._judge(i, end, head, modifiers, negated))
            i = end
        return found or self._unrecognized()

    def _match(self, i: int) -> int:
        for size in (3, 2, 1):
            phrase = " ".join(t.word for t in self.t[i : i + size])
            if len(self.t) >= i + size and phrase in DIRECTION:
                return size
        return 0

    def _joined(self, previous_end: int, stop: int) -> bool:
        """Only list glue lies between the previous feeling and this one."""
        between = self.t[previous_end : stop + 1]
        glue = {",", "and", "or", "but", "then", "nor", "yet", "anymore", '"', "—", "–"}
        return bool(between) and all(t.word in glue | ADVERBS for t in between)

    def _coordinated(self, previous_end: int, stop: int, end: int) -> bool:
        between = [t.word for t in self.t[previous_end : stop + 1]]
        after = self.t[end].word if end < len(self.t) else "."
        return (
            between[-1:] in (["and"], ["but"])
            and after in OWN_REASON
            and not set(between[:-1]) & (BE | FEEL | BOUNDARY | set(SUBJECTS) | {".", '"'})
        )

    def _experienced(self, i: int) -> Feeling | None:
        """ "It frightened me": the verb names the feeling and its object is the narrator."""
        if self.t[i].word not in EXPERIENCED or [t.word for t in self.t[i + 1 : i + 2]] != ["me"]:
            return None
        chain, k = self._back(i - 1)
        if "to" in chain or k < 0 or self.t[k].word in WANTING | {"to"}:
            return None
        before = k - 1
        for j in range(k, -1, -1):  # "She said the noise upset me" is her account
            if self.t[j].word in SAYING:
                before = j
                break
            if self.t[j].word in BOUNDARY - {"that"}:
                break
        nobody = self._nobody(k) or self.t[k].word == "nothing"
        verb = self.t[i].word
        chain = [("makes" if verb.endswith("s") else "made"), *chain]
        head = _Head("negated" if nobody else "client", i, chain, "made", before)
        felt = self._judge(i, i + 1, head, [], self._negated(head, [], i + 2))
        return replace(felt, end=self.t[i + 1].end)

    def _back(self, k: int) -> tuple[list[str], int]:
        """Auxiliaries and adverbs ending at k, nearest first, and the index before them."""
        found: list[str] = []
        while k >= 0 and (self.t[k].word in AUX | FEEL | ADVERBS or self.t[k].word.endswith("ly")):
            found.append(self.t[k].word)
            k -= 1
        return found, k

    def _head(self, i: int) -> tuple[_Head | None, list[str], int]:
        """Walk back from a feeling word to the verb and person it belongs to."""
        words = [t.word for t in self.t]
        noun = words[i] in NOUNS
        j = i - 1
        modifiers: list[str] = []
        while j >= 0 and (words[j] in ADVERBS or words[j].endswith("ly")):
            modifiers.append(words[j])
            j -= 1
        if j < 0:
            return None, modifiers, j
        verb = words[j]
        if verb in OBJECTS and j and words[j - 1] in CAUSES and not noun:
            chain, _ = self._back(j - 2)
            head = _Head(OBJECTS[verb], j - 1, [words[j - 1], *chain], "made", j - 2)
            return head, modifiers, j
        if verb == "i" and words[i] in ("worried", "panicked"):
            return _Head("client", j, [], "was", j - 1), modifiers, j
        heads = FEEL | ({"have", "had"} if noun else BE)
        if verb not in heads or (words[i] in FEEL_ONLY and verb not in FEEL):
            return None, modifiers, j
        chain, k = self._back(j - 1)
        chain = [verb, *chain]
        if k >= 1 and words[k] in OBJECTS and words[k - 1] in CAUSES | {"let", "lets"}:
            head = _Head(OBJECTS[words[k]], k - 1, [words[k - 1], *chain], "made", k - 2)
            return head, modifiers, j
        return self._subject(k, chain, verb), modifiers, j

    def _subject(self, k: int, chain: list[str], verb: str) -> _Head | None:
        participle = verb == "feeling" and not set(chain) & (BE - {"get", "got"})
        if k < 0:
            return None if participle else _Head("dropped", 0, chain, verb, -1)
        word = self.t[k].word
        if word in WANTING or chain[-1] == "to":  # "pressure to be happy" states no feeling
            return None
        if self._nobody(k):
            return _Head("negated", k, chain, verb, k - 1)
        if word in SUBJECTS:
            return _Head(SUBJECTS[word], k, chain, verb, k - 1)
        if [t.word for t in self.t[max(0, k - 2) : k + 1]] == ["part", "of", "me"]:
            whose = "negated" if k > 2 and self.t[k - 3].word == "no" else "client"
            return _Head(whose, k - 2, chain, verb, k - 3)
        if word in ("without", "of", "about", "from", "by"):
            return _Head("negated" if word == "without" else "none", k, chain, verb, k - 1)
        if word in BOUNDARY or word == '"' or participle:
            return self._inherited(k, chain, verb)
        if word in PEOPLE or self._is_name(k):
            return _Head("other", k, chain, verb, k - 1)
        if word in ("it", "that", "this") and verb in FEEL:
            return _Head("none", k, chain, verb, k - 1)
        return None

    def _inherited(self, k: int, chain: list[str], verb: str) -> _Head:
        """The verb has no subject of its own ("I left and felt sad"): use the last one."""
        while k >= 0:
            word = self.t[k].word
            if word in SUBJECTS:
                return _Head(SUBJECTS[word], k, chain, verb, k - 1, inherited=True)
            if word in PEOPLE or self._is_name(k):
                start = k
                while start and self.t[start - 1].word in ("my", "the", "our", "his", "her", "a"):
                    start -= 1
                if start == 0 or self.t[start - 1].word in BOUNDARY:
                    return _Head("other", k, chain, verb, start - 1, inherited=True)
            k -= 1
        return _Head("dropped", 0, chain, verb, -1)

    def _nobody(self, k: int) -> bool:
        words = [t.word for t in self.t[max(0, k - 2) : k + 1]]
        return (
            words[-1] in ("nobody", "none", "neither")
            or words[-2:] == ["no", "one"]
            or (words[0] in ("none", "neither") and words[1:2] == ["of"])
        )

    def _is_name(self, k: int) -> bool:
        return k > 0 and self.t[k].raw[:1].isupper() and self.t[k].word != "i"

    def _negated(self, head: _Head, modifiers: list[str], end: int) -> bool:
        if head.subject == "negated":
            return True
        backwards = [*modifiers, *head.chain]
        said = " ".join(reversed(backwards))
        after = {t.word for t in self.t[end:]}
        if re.search(r"\bnot (?:only|just|merely)\b", said) and "but" in after:
            return False
        if re.search(r"\bcan not (?:help|stop)\b", said):
            return False
        if re.search(r"\b(?:almost|nearly)\b(?! (?:always|every))", said):
            return True
        if {"not", "never", "stopped", "stop", *BARELY} & set(backwards) or "no longer" in said:
            return True
        lead = " ".join(t.word for t in self.t[max(0, head.before - 5) : head.before + 1])
        return bool(
            re.search(
                r"\b(?:not|never) (?:really )?(?:think|say|believe|that|mean)(?: that)?$", lead
            )
            or re.search(r"\b(?:anything but|far from)$", lead)
        )

    def _judge(self, i: int, end: int, head: _Head, modifiers: list[str], negated: bool) -> Feeling:
        surface = " ".join(t.word for t in self.t[i:end])
        label = surface.capitalize()
        if modifiers and modifiers[0] in ("less", "more"):
            label = f"{modifiers[0]} {surface}".capitalize()
        span = (self.t[head.start].start, self.t[end - 1].end)
        time = self._time(head)

        def result(verdict: Verdict, reason: str | None = None) -> Feeling:
            return Feeling(verdict, label, time, *span, reason)

        absent = self._absent_cause(head)
        if negated or absent == "negated":
            return result("negated")
        if self.t[i].quoted:
            if head.subject == "client" and self._quote_speaker(i) == "other":
                return result("other")
            return result("unclear", QUOTED)
        if head.subject == "other":
            return result("other")
        if head.subject != "client":
            return result("unclear", GROUP)
        if absent:
            return result("unclear", UNSURE)
        if SARCASM.search(self.lower):
            return result("unclear", NOT_LITERAL)
        before = [t.word for t in self.t[max(0, head.before - 7) : head.before + 1]]
        # "He was like, I am ..." and "Mum signed, I am ..." quote without quotation marks.
        if before[-1:] in ([","], [":"]) and set(before[-2:-1]) & (
            SAYING | set(OBJECTS) | {"like"}
        ):
            before.pop()
        for filler in ("that", "down"):
            if before and before[-1] == filler:
                before.pop()
        if before[-1:] == ["like"]:
            return result("unclear", QUOTED)
        if before[-2:] == ["as", "if"]:
            return result("unclear", NOT_LITERAL)
        if before[-1:] in (["if"], ["whether"]) and {"ask", "asks", "asked"} & set(before):
            return result("unclear", SECOND_HAND)
        if not head.inherited and self._second_hand(before):
            return result("unclear", SECOND_HAND)
        if HEDGES.search(self.lower) or {"might", "may"} & set(head.chain):
            return result("unclear", UNSURE)
        if surface in BE_AMBIGUOUS and head.verb not in FEEL | {"made"}:
            return result("unclear", EVENT_OR_FEELING)
        after = self.t[end].word if end < len(self.t) else "."
        if surface == "hurt" and after not in ("about", "that", "when", "because", "by"):
            if head.verb not in FEEL | {"made"}:
                return result("unclear", EVENT_OR_FEELING)
        if surface == "afraid" and after.isalpha() and after not in AFRAID_OF:
            return result("unclear", NOT_LITERAL)
        return result("client")

    def _absent_cause(self, head: _Head) -> Verdict | None:
        """ "Nobody made me feel left out" denies it. "Nobody calling made me sad" may not."""
        if head.verb != "made":
            return None
        cause: list[str] = []
        k = head.before
        while k >= 0 and self.t[k].word not in BOUNDARY | {".", "?", "!", "\n"}:
            cause.insert(0, self.t[k].word)
            k -= 1
        size = 2 if cause[:2] == ["no", "one"] else 1
        if size == 1 and cause[:1] not in (["nobody"], ["nothing"], ["no-one"], ["none"]):
            return None
        return "negated" if all(w in ADVERBS for w in cause[size:]) else "unclear"

    def _second_hand(self, before: list[str]) -> bool:
        """True for "She thought I was angry", false for "I told her I was angry"."""
        rest = list(before)
        while rest and rest[-1] in OBJECTS:
            rest.pop()
        if not rest or rest.pop() not in SAYING | {"informed", "assured"}:
            return False
        if rest and rest[-1] in BE:
            return True  # "I was told I was angry"
        while rest and (rest[-1] in AUX | ADVERBS or rest[-1].endswith("ly")):
            rest.pop()
        return not rest or rest[-1] not in ("i", "and", "then")

    def _quote_speaker(self, i: int) -> str | None:
        for t in self.t[:i]:
            if t.quoted or t.word == '"':
                continue
            if t.word in SUBJECTS:
                return SUBJECTS[t.word]
            if t.word in PEOPLE or (t.raw[:1].isupper() and t.start > self.t[0].start):
                return "other"
        return None

    def _time(self, head: _Head) -> TimeContext:
        chain = set(head.chain)
        words = [t.word for t in self.t]
        at = head.start
        lead = words[max(0, head.before) : at]
        if {"if", "unless", "wish", "imagine", "suppose"} & set(lead):
            return "hypothetical"
        if {"would", "could", "should"} & chain:
            return "hypothetical"
        if "will" in chain or {"going", "to"} <= chain:
            return "hypothetical" if {"if", "unless"} & set(words) else "future"
        present = head.verb in {"am", "is", "are", "feel", "feels", "get", "gets"}
        if head.verb in {"feeling", "been", "getting"}:
            present = bool(chain & {"am", "is", "are", "have", "has", "can"})
        if head.verb == "made":
            present = head.chain[0] in {"make", "makes", "leaves", "keeps", "gets"}
        if chain & {"did", "used"} or (head.verb != "made" and "had" in chain):
            present = False
        if self._marker(self.t[at].start) == "today":
            return "today"
        if not present:
            return "past"
        if HABIT & (set(words[:at]) | chain) or "whenever" in words or head.verb == "made":
            return "unknown"
        return "current"

    def _marker(self, position: int) -> str | None:
        """The time phrase that governs this clause: its own, else the nearest one before it."""
        first = low = self.t[0].start
        high = self.t[-1].end
        for t in self.t:
            if t.word in CLAUSE:
                if t.start < position:
                    low = t.start
                else:
                    high = min(high, t.start)
        marks = [(m.start(), "today") for m in _TODAY.finditer(self.text, first, high)]
        marks += [(m.start(), "past") for m in _PAST.finditer(self.text, first, high)]
        inside = [m for m in marks if m[0] >= low]
        if inside:
            return min(inside, key=lambda m: abs(m[0] - position))[1]
        return max(marks)[1] if marks else None

    def _unrecognized(self) -> list[Feeling]:
        """ "I felt" plus a feeling-shaped word: worth asking about, never worth guessing."""
        words = [t.word for t in self.t]
        if "i just love it when" in " ".join(words):
            span = (self.t[0].start, self.t[-1].end)
            return [Feeling("unclear", "love", "unknown", *span, NOT_LITERAL)]
        for i, word in enumerate(words):
            if word not in ("feel", "felt") or self.t[i].quoted:
                continue
            chain, k = self._back(i - 1)
            head = self._subject(k, [word, *chain], word)
            j = i + 1
            while j < len(words) and (words[j] in ADVERBS or words[j].endswith("ly")):
                j += 1
            if head is None or head.subject != "client" or j >= len(words):
                continue
            if {"not", "never"} & set(chain):
                continue
            if words[j] == "like" or _FEELING_SHAPE.match(words[j]):
                span = (self.t[head.start].start, self.t[j].end)
                return [Feeling("unclear", words[j], "unknown", *span, OPEN_WORDING)]
        return []
