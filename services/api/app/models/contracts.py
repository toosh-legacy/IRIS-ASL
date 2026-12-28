"""Pydantic mirror of apps/web/lib/types.ts. Change both together."""

from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    PlainSerializer,
    StrictBool,
    StringConstraints,
    field_validator,
)

Role = Literal["therapist", "client"]
Mode = Literal["fixture", "live"]
Scope = Literal["live_processing", "transcript_persistence", "clip_retention", "memory_retrieval"]
SCOPES: tuple[Scope, ...] = (
    "live_processing",
    "transcript_persistence",
    "clip_retention",
    "memory_retrieval",
)
TranscriptState = Literal["provisional", "finalizing", "settled", "corrected", "retracted"]
Verification = Literal["unreviewed", "confirmed", "rejected"]
Provider = Literal["iris5", "asr1", "fixture"]
ProcessingState = Literal["idle", "starting", "active", "paused", "error"]
ContextKind = Literal[
    "situation",
    "reported_feeling",
    "reported_thought",
    "reported_action",
    "reported_sensation",
    "patient_goal",
]
TimeContext = Literal["current", "today", "past", "future", "hypothetical", "unknown"]
Subject = Literal["client", "other", "unknown"]
Origin = Literal["fixture", "rules", "model"]
RankingMode = Literal["lexical", "hybrid_vector"]

Timestamp = Annotated[datetime, PlainSerializer(lambda d: d.isoformat(), return_type=str)]
Id = Annotated[str, StringConstraints(min_length=1, max_length=200)]


class Wire(BaseModel):
    """Outgoing shapes."""

    model_config = ConfigDict(extra="forbid")


class Body(BaseModel):
    """Incoming shapes: unknown keys are rejected and strings are trimmed."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class User(Wire):
    id: str
    display_name: str
    role: Role


class ClientRef(Wire):
    id: str
    display_name: str


class Transcript(Wire):
    session_id: str
    stream_id: str
    utterance_id: str
    revision: int
    speaker: Role
    speaker_name: str
    source_language: Literal["ase", "en"]
    translation_language: Literal["en"] = "en"
    t_start_ms: int
    t_end_ms: int
    text: str
    state: TranscriptState
    verification: Verification = "unreviewed"
    provider: Provider
    source_clip_available: bool = False
    persisted: bool = False


class ContextItem(Wire):
    id: str
    kind: ContextKind
    value: str
    subject: Subject
    time_context: TimeContext
    source_span: str
    origin: Origin
    verification: Literal["candidate", "confirmed"] = "candidate"


class UtteranceContext(Wire):
    utterance_id: str
    source_revision: int
    topic: str | None = None
    items: list[ContextItem] = Field(default_factory=list)
    needs_clarification: bool = False
    clarification_reason: str | None = None


class RelatedFeeling(Wire):
    value: str
    time_context: TimeContext
    source_span: str


class RelatedRecord(Wire):
    utterance_id: str
    session_id: str
    session_label: str
    occurred_at: Timestamp
    t_start_ms: int
    quote: str
    topic: str | None = None
    verification: Literal["confirmed"] = "confirmed"
    reason: str
    matched_terms: list[str] = Field(default_factory=list)
    contrast: bool = False
    feelings: list[RelatedFeeling] = Field(default_factory=list)


class Retrieval(Wire):
    for_utterance_id: str | None = None
    source_revision: int | None = None
    ranking_mode: RankingMode = "lexical"
    results: list[RelatedRecord] = Field(default_factory=list)


class Evidence(Wire):
    utterance_id: str
    session_id: str
    session_label: str
    occurred_at: Timestamp
    t_start_ms: int
    speaker: Role
    text: str
    revision: int
    topic: str | None = None
    verification: Verification
    corrected: bool = False
    source_clip_available: bool = False
    items: list[ContextItem] = Field(default_factory=list)


class FeelingMention(Wire):
    utterance_id: str
    session_id: str
    value: str


class FeelingFamily(Wire):
    id: str
    label: str
    direction: int  # -1 unpleasant, 1 pleasant, 0 neither
    mentions: list[FeelingMention]


class FeelingLink(Wire):
    """Two lines from different meetings about the same matter. A suggestion, never a cause."""

    kind: Literal["changed", "returned"]
    from_utterance_id: str
    to_utterance_id: str
    from_value: str
    to_value: str
    # The line just before, when the feeling itself does not say what it is about.
    from_about_id: str | None = None
    to_about_id: str | None = None
    topic: str | None = None
    shared: list[str] = Field(default_factory=list)


class Threads(Wire):
    families: list[FeelingFamily] = Field(default_factory=list)
    links: list[FeelingLink] = Field(default_factory=list)
    by_meaning: bool = False


class StoryPoint(Wire):
    """A feeling on one line: the person's word, or a guess that names its reasons."""

    utterance_id: str
    family: str
    label: str
    direction: int  # -1 unpleasant, 1 pleasant, 0 neither
    value: str
    origin: Literal["said", "suggested", "accepted"]
    why: list[str] = Field(default_factory=list)
    because: list[str] = Field(default_factory=list)


class Moment(Wire):
    """What a point in time is called, in place of "Session 4"."""

    utterance_id: str
    title: str
    by: Literal["therapist", "words"]


class Event(Wire):
    """What a feeling was about, in the person's words or the therapist's title."""

    utterance_id: str  # the line with the feeling
    from_utterance_id: str  # the line that names the event, which can be the same one
    title: str  # empty when nothing close by names one
    tag: str = ""  # who or what it was with, when the title does not say
    feelings: list[StoryPoint]


class Want(Wire):
    """Something the person said they want, and the later line where it came true, if it has."""

    utterance_id: str
    title: str
    met_by: str | None = None


class LensStep(Wire):
    utterance_id: str
    part: str


class LensLink(Wire):
    """Two lines and what the pair is in this framework's terms. Order in time, never a cause."""

    from_utterance_id: str
    to_utterance_id: str
    meaning: str


class Lens(Wire):
    id: str
    label: str
    source: str
    about: str
    parts: list[str]
    steps: list[LensStep]
    links: list[LensLink]


class Story(Wire):
    points: list[StoryPoint] = Field(default_factory=list)
    moments: list[Moment] = Field(default_factory=list)
    wants: list[Want] = Field(default_factory=list)
    lenses: list[Lens] = Field(default_factory=list)
    events: list[Event] = Field(default_factory=list)


class InsightLine(Wire):
    """A line someone said, with the feeling on it, so that every count can be checked."""

    utterance_id: str
    session_id: str
    occurred_at: Timestamp
    text: str
    before: str | None = None  # the person's own line that says what this one is about
    feeling: str
    direction: int


class VisitSeen(Wire):
    session_id: str
    date: Timestamp
    title: str
    checkin: int | None = None  # the person's own answer, 1 very hard to 5 very good
    pleasant: int = 0
    unpleasant: int = 0


class KindSeen(Wire):
    label: str
    direction: int
    sessions: list[str]  # the visits it came up in, oldest first
    last: InsightLine


class Theme(Wire):
    """A person, place or matter, and in how many visits it came up next to a feeling."""

    key: str
    label: str
    unpleasant: int
    pleasant: int
    visits: int
    lines: list[InsightLine]


class Goal(Wire):
    title: str
    said_at: Timestamp
    met_at: Timestamp | None = None
    text: str  # the line it was met in, or else the line it was said in


class Agreed(Wire):
    """The latest plan that was shared, and what the therapist asked for since."""

    title: str
    body: str
    shared_at: Timestamp


class ToDo(Wire):
    title: str
    due_at: Timestamp
    done: bool


class Insights(Wire):
    """What the visits so far say about four questions, with the lines behind each answer."""

    visits: list[VisitSeen] = Field(default_factory=list)
    kinds: list[KindSeen] = Field(default_factory=list)
    themes: list[Theme] = Field(default_factory=list)
    goals: list[Goal] = Field(default_factory=list)
    good_times: list[InsightLine] = Field(default_factory=list)
    plan: Agreed | None = None
    to_do: list[ToDo] = Field(default_factory=list)
    # One sentence for each view.
    progress: str = ""
    returning: str = ""
    around: str = ""


class ReadingLink(Wire):
    """What the latest line has to do with an earlier one, in one lens."""

    lens: str
    meaning: str
    utterance_id: str
    session_label: str
    occurred_at: Timestamp
    text: str


class CallTheme(Wire):
    """What the feelings of this call are around, counted in feelings."""

    label: str
    unpleasant: int = 0
    pleasant: int = 0


class CallKind(Wire):
    """A feeling of this call, and how many earlier visits had the same kind."""

    value: str
    label: str
    direction: int
    visits_before: int


class CallSoFar(Wire):
    """How this call is going. Counted from what was said, with the last visit to compare."""

    moving: str = ""
    pleasant: int = 0
    unpleasant: int = 0
    last: VisitSeen | None = None
    around: list[CallTheme] = Field(default_factory=list)
    kinds: list[CallKind] = Field(default_factory=list)


class Reading(Wire):
    """The story engine on a call that is still going: the latest line, and the meeting so far."""

    utterance_id: str | None = None
    text: str = ""
    points: list[StoryPoint] = Field(default_factory=list)
    parts: list[tuple[str, str]] = Field(default_factory=list)  # lens, part
    links: list[ReadingLink] = Field(default_factory=list)
    so_far: list[StoryPoint] = Field(default_factory=list)
    wants: list[Want] = Field(default_factory=list)
    # What earlier visits hold on the matter being talked about now.
    recall: Theme | None = None
    events: list[Event] = Field(default_factory=list)
    call: CallSoFar = Field(default_factory=CallSoFar)
    # Open wants whose matter was named in this call: the want's line -> the matter.
    raised: dict[str, str] = Field(default_factory=dict)


class Annotation(Wire):
    id: str
    session_id: str
    utterance_id: str | None = None
    kind: Literal["note", "observation"]
    body: str
    status: Literal["active", "source_withdrawn"]
    author_name: str
    created_at: Timestamp
    updated_at: Timestamp


class SummaryItem(Wire):
    id: Id
    text: Annotated[str, StringConstraints(min_length=1, max_length=2000)]
    source_utterance_ids: list[Id] = Field(default_factory=list, max_length=50)
    origin: Literal["evidence", "clinician"]


class Summary(Wire):
    session_id: str
    items: list[SummaryItem]
    status: Literal["draft", "approved"]
    revision: int
    updated_at: Timestamp


class ConsentState(Wire):
    participant_id: str
    role: Role
    scopes: dict[Scope, bool]
    version: int


class Participant(Wire):
    user_id: str
    display_name: str
    role: Role
    online: bool


class ProviderStatus(Wire):
    stream: Role
    provider: Provider
    state: ProcessingState = "idle"
    activity: Literal["signing", "idle"] | None = None
    code: str | None = None
    message: str | None = None


class ProcessingHold(Wire):
    user_id: str
    role: Role


class SessionState(Wire):
    id: str
    label: str
    mode: Mode
    state: Literal["open", "ended"]
    started_at: Timestamp
    client: ClientRef
    participants: list[Participant]
    consents: list[ConsentState]
    streams: dict[Role, ProviderStatus]
    processing_hold: ProcessingHold | None = None


class SessionSummary(Wire):
    id: str
    label: str
    state: Literal["open", "ended"]
    mode: Mode
    started_at: Timestamp
    ended_at: Timestamp | None = None
    topics: list[str] = Field(default_factory=list)
    feelings: list[str] = Field(default_factory=list)
    approved_count: int = 0
    note_count: int = 0
    memory_allowed: bool = False


class LiveCredentials(Wire):
    client_secret: str
    expires_at: int | float | str
    ice_servers: list[dict[str, Any]]
    calls_url: str
    modality: Literal["slr", "asr"]


class RecognitionStart(Wire):
    mode: Mode
    stream_id: str
    credentials: LiveCredentials | None = None


class TherapistSnapshot(Wire):
    contexts: list[UtteranceContext] = Field(default_factory=list)
    retrieval: Retrieval | None = None


# --- Signaling ---


class SessionDescription(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type: Literal["offer", "answer", "pranswer", "rollback"]
    sdp: Annotated[str, StringConstraints(max_length=60_000)] = ""


class IceCandidate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    candidate: Annotated[str, StringConstraints(max_length=4000)] = ""
    sdpMid: Annotated[str, StringConstraints(max_length=100)] | None = None
    sdpMLineIndex: int | None = None
    usernameFragment: Annotated[str, StringConstraints(max_length=300)] | None = None


class ReadySignal(Body):
    kind: Literal["ready"]


class DescriptionSignal(Body):
    kind: Literal["description"]
    description: SessionDescription


class CandidateSignal(Body):
    kind: Literal["candidate"]
    candidate: IceCandidate | None


class MediaSignal(Body):
    kind: Literal["media"]
    mic: bool
    camera: bool


class ByeSignal(Body):
    kind: Literal["bye"]


SignalPayload = Annotated[
    ReadySignal | DescriptionSignal | CandidateSignal | MediaSignal | ByeSignal,
    Field(discriminator="kind"),
]


# --- Server events. LiveSession.broadcast adds schema_version, session_id and sequence. ---


class SnapshotEvent(Wire):
    type: Literal["snapshot"] = "snapshot"
    session: SessionState
    transcripts: list[Transcript]
    therapist: TherapistSnapshot | None = None


class SessionStateEvent(Wire):
    type: Literal["session.state"] = "session.state"
    session: SessionState


class ConsentEvent(Wire):
    type: Literal["consent.updated"] = "consent.updated"
    consents: list[ConsentState]


class TranscriptEvent(Wire):
    type: Literal["transcript.updated"] = "transcript.updated"
    transcript: Transcript


class TranscriptRemovedEvent(Wire):
    type: Literal["transcript.removed"] = "transcript.removed"
    utterance_id: str


class ProviderStatusEvent(Wire):
    type: Literal["provider.status"] = "provider.status"
    status: ProviderStatus


class ContextEvent(Wire):
    type: Literal["context.updated"] = "context.updated"
    status: Literal["loading", "ready", "error", "removed"]
    utterance_id: str
    context: UtteranceContext | None = None


class RetrievalEvent(Wire):
    type: Literal["retrieval.updated"] = "retrieval.updated"
    retrieval: Retrieval


class SignalEvent(Wire):
    type: Literal["signal"] = "signal"
    sender: Role = Field(alias="from")
    payload: SignalPayload


class ErrorEvent(Wire):
    type: Literal["error"] = "error"
    code: str
    message: str


class PongEvent(Wire):
    type: Literal["pong"] = "pong"


ServerEvent = (
    SnapshotEvent
    | SessionStateEvent
    | ConsentEvent
    | TranscriptEvent
    | TranscriptRemovedEvent
    | ProviderStatusEvent
    | ContextEvent
    | RetrievalEvent
    | SignalEvent
    | ErrorEvent
    | PongEvent
)


# --- Browser frames ---


class AuthFrame(Body):
    type: Literal["auth"]
    token: Annotated[str, StringConstraints(max_length=4000)]


class SignalFrame(Body):
    type: Literal["signal"]
    payload: SignalPayload


class ProviderEventFrame(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type: Literal["provider.event"]
    stream_id: Id
    event: dict[str, Any]


class ProviderFailedFrame(Body):
    type: Literal["provider.failed"]
    stream_id: Id
    code: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_.-]{1,64}$")]


class PingFrame(Body):
    type: Literal["ping"]


ClientEvent = Annotated[
    AuthFrame | SignalFrame | ProviderEventFrame | ProviderFailedFrame | PingFrame,
    Field(discriminator="type"),
]


# --- REST bodies and envelopes (core and pipeline) ---


class ErrorDetail(Wire):
    code: str
    message: str


class ApiError(Wire):
    error: ErrorDetail


class LoginBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: Annotated[str, StringConstraints(min_length=3, max_length=254)]
    password: Annotated[str, StringConstraints(min_length=1, max_length=200)]


class AuthResult(Wire):
    token: str
    user: User


class DemoLaunch(Wire):
    session_id: str
    client_id: str
    therapist: AuthResult
    client: AuthResult


class Me(Wire):
    user: User
    clients: list[ClientRef]
    waiting: list[str]  # clients who have not set up their own sign-in; always empty for a client


class ClientBody(Body):
    display_name: Annotated[str, StringConstraints(min_length=1, max_length=80)]


class ClientInvite(Wire):
    client: ClientRef
    code: str
    expires_at: Timestamp


InviteCode = Annotated[str, StringConstraints(min_length=16, max_length=100)]


class InviteBody(Body):
    code: InviteCode


class InviteOffer(Wire):
    display_name: str
    therapist_name: str
    needs_password: bool


class InviteAcceptBody(BaseModel):
    # Not Body: a password must arrive exactly as it was typed.
    model_config = ConfigDict(extra="forbid")
    code: InviteCode
    email: (
        Annotated[str, StringConstraints(max_length=254, pattern=r"^\s*[^@\s]+@[^@\s]+\s*$")] | None
    ) = None
    password: Annotated[str, StringConstraints(min_length=10, max_length=200)] | None = None


class SessionCreateBody(Body):
    client_id: Id
    label: Annotated[str, StringConstraints(min_length=1, max_length=120)] | None = None


# --- Portal: calendar, therapist records and the history assistant ---

RecordKind = Literal["meeting_note", "prescription", "plan"]
Title = Annotated[str, StringConstraints(min_length=1, max_length=120)]
RecordText = Annotated[str, StringConstraints(min_length=1, max_length=8000)]
Rating = Annotated[int, Field(ge=1, le=5, strict=True)]


class PatientRecord(Wire):
    id: str
    client_id: str
    meeting_id: str | None = None
    meeting_title: str | None = None
    kind: RecordKind
    title: str
    body: str
    author_name: str
    mine: bool
    published_at: Timestamp | None = None
    created_at: Timestamp
    updated_at: Timestamp
    topics: list[str] = Field(default_factory=list)


class RecordList(Wire):
    records: list[PatientRecord]


class RecordBody(Body):
    kind: RecordKind
    title: Title
    body: RecordText
    publish: StrictBool = False
    meeting_id: Id | None = None
    session_id: Id | None = None


class RecordPatch(Body):
    title: Title | None = None
    body: RecordText | None = None
    publish: StrictBool | None = None


class Meeting(Wire):
    id: str
    client: ClientRef
    therapist_name: str
    title: str
    starts_at: Timestamp
    duration_min: int
    status: Literal["upcoming", "open", "ended", "missed", "cancelled"]
    joinable: bool
    session_id: str | None = None
    checkin: int | None = None
    records: list[PatientRecord] = Field(default_factory=list)


class MeetingList(Wire):
    meetings: list[Meeting]


class MeetingBody(Body):
    client_id: Id
    title: Title
    starts_at: AwareDatetime
    duration_min: Annotated[int, Field(ge=5, le=480)] = 50


class MeetingJoin(Wire):
    session_id: str


ReminderKind = Literal["reminder", "check_in"]


class Reminder(Wire):
    id: str
    client: ClientRef  # whose calendar it is on
    kind: ReminderKind
    title: str
    due_at: Timestamp
    done: bool
    set_by: str
    mine: bool  # the caller wrote it, so the caller can delete it


class ReminderList(Wire):
    reminders: list[Reminder]


class ReminderBody(Body):
    title: Title
    due_at: AwareDatetime
    kind: ReminderKind = "reminder"
    client_id: Id | None = None  # needed from a therapist; a patient writes their own


class ReminderPatch(Body):
    done: StrictBool


class MomentBody(Body):
    title: Title


class WantBody(Body):
    title: Title
    met_by: Id | None = None


class ToneBody(Body):
    family: Id
    accepted: StrictBool


class CheckinBody(Body):
    rating: Rating | None


class AskBody(Body):
    question: Annotated[str, StringConstraints(min_length=1, max_length=500)]


class AskAnswer(Wire):
    text: str
    lines: list[RelatedRecord] = Field(default_factory=list)
    records: list[PatientRecord] = Field(default_factory=list)
    meetings: list[Meeting] = Field(default_factory=list)


class JoinResult(Wire):
    session: SessionState
    capabilities: list[str]


class ConsentBody(Body):
    # Strict: consent is a real true, never something that merely reads like one.
    scopes: dict[Scope, StrictBool] = Field(min_length=1)


class CallBody(Body):
    stream_id: Id
    call_url: Annotated[str, StringConstraints(min_length=1, max_length=2000)]


class TranscriptList(Wire):
    transcripts: list[Transcript]


class UtterancePatch(Body):
    action: Literal["correct", "retract"]
    expected_revision: Annotated[int, Field(ge=1)]
    text: Annotated[str, StringConstraints(min_length=1, max_length=2000)] | None = None


class DismissBody(Body):
    from_utterance_id: Id
    to_utterance_id: Id


class SessionPage(Wire):
    sessions: list[SessionSummary]
    next_cursor: str | None = None


class EvidenceList(Wire):
    evidence: list[Evidence]


class AnnotationBody(Body):
    body: Annotated[str, StringConstraints(min_length=1, max_length=4000)]
    kind: Literal["note", "observation"] = "note"
    utterance_id: Id | None = None


class AnnotationPatch(Body):
    body: Annotated[str, StringConstraints(min_length=1, max_length=4000)]


class AnnotationList(Wire):
    annotations: list[Annotation]


class SummaryPatch(Body):
    items: list[SummaryItem] = Field(max_length=100)

    @field_validator("items")
    @classmethod
    def room_for_prefix(cls, items: list[SummaryItem]) -> list[SummaryItem]:
        """Saving puts "item_" in front of an id. Past the limit it could not be read back."""
        if any(len(i.id) > 190 for i in items):
            raise ValueError("id too long")
        return items

    status: Literal["draft", "approved"]
    expected_revision: Annotated[int, Field(ge=1)]
