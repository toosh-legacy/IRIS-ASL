/** Wire types shared with the API. docs/CONTRACT.md is the authority; change both together. */

export type Role = "therapist" | "client";
export type Mode = "fixture" | "live";
export type Scope =
  | "live_processing"
  | "transcript_persistence"
  | "clip_retention"
  | "memory_retrieval";
export type TranscriptState = "provisional" | "finalizing" | "settled" | "corrected" | "retracted";
export type Verification = "unreviewed" | "confirmed" | "rejected";

export interface User {
  id: string;
  display_name: string;
  role: Role;
}
export interface ClientRef {
  id: string;
  display_name: string;
}

export interface Me {
  user: User;
  clients: ClientRef[];
  /** Clients who have not set up their own sign-in yet. Always empty for a client. */
  waiting: string[];
}

export interface ClientInvite {
  client: ClientRef;
  code: string;
  expires_at: string;
}

export interface InviteOffer {
  display_name: string;
  therapist_name: string;
  needs_password: boolean;
}

export interface Transcript {
  session_id: string;
  stream_id: string;
  utterance_id: string;
  revision: number;
  speaker: Role;
  speaker_name: string;
  source_language: "ase" | "en";
  translation_language: "en";
  t_start_ms: number;
  t_end_ms: number;
  text: string;
  state: TranscriptState;
  verification: Verification;
  provider: "iris5" | "asr1" | "fixture";
  source_clip_available: boolean;
  /** True once saved to the patient's history. */
  persisted: boolean;
}

export type ContextKind =
  | "situation"
  | "reported_feeling"
  | "reported_thought"
  | "reported_action"
  | "reported_sensation"
  | "patient_goal";
export type TimeContext = "current" | "today" | "past" | "future" | "hypothetical" | "unknown";

export interface ContextItem {
  id: string;
  kind: ContextKind;
  value: string;
  subject: "client" | "other" | "unknown";
  time_context: TimeContext;
  source_span: string;
  origin: "fixture" | "rules" | "model";
  verification: "candidate" | "confirmed";
}
export interface UtteranceContext {
  utterance_id: string;
  source_revision: number;
  topic: string | null;
  items: ContextItem[];
  needs_clarification: boolean;
  clarification_reason: string | null;
}

export interface RelatedRecord {
  utterance_id: string;
  session_id: string;
  session_label: string;
  occurred_at: string;
  t_start_ms: number;
  quote: string;
  topic: string | null;
  verification: "confirmed";
  reason: string;
  matched_terms: string[];
  /** Reported feeling differs in direction from the current one; shown as contrast, not as change. */
  contrast: boolean;
  feelings: { value: string; time_context: TimeContext; source_span: string }[];
}
export interface Retrieval {
  for_utterance_id: string | null;
  source_revision: number | null;
  ranking_mode: "lexical" | "hybrid_vector";
  results: RelatedRecord[];
}

export interface Evidence {
  utterance_id: string;
  session_id: string;
  session_label: string;
  occurred_at: string;
  t_start_ms: number;
  speaker: Role;
  text: string;
  revision: number;
  topic: string | null;
  verification: Verification;
  corrected: boolean;
  source_clip_available: boolean;
  items: ContextItem[];
}
export interface FeelingFamily {
  id: string;
  label: string;
  /** -1 unpleasant, 1 pleasant, 0 neither. */
  direction: number;
  mentions: { utterance_id: string; session_id: string; value: string }[];
}
/** Two lines from different meetings about the same matter. A suggestion, never a cause. */
export interface FeelingLink {
  kind: "changed" | "returned";
  from_utterance_id: string;
  to_utterance_id: string;
  from_value: string;
  to_value: string;
  /** The line just before, when the feeling itself does not say what it is about. */
  from_about_id: string | null;
  to_about_id: string | null;
  topic: string | null;
  shared: string[];
}
export interface Threads {
  families: FeelingFamily[];
  links: FeelingLink[];
  by_meaning: boolean;
}

/** A feeling on one line: the person's word, or a guess that names its reasons. */
export interface StoryPoint {
  utterance_id: string;
  family: string;
  label: string;
  /** -1 unpleasant, 1 pleasant, 0 neither. */
  direction: number;
  value: string;
  origin: "said" | "suggested" | "accepted";
  why: string[];
  because: string[];
}
export interface Moment {
  utterance_id: string;
  title: string;
  by: "therapist" | "words";
}
/** Something the person said they want, and the later line where it came true. */
export interface Want {
  utterance_id: string;
  title: string;
  met_by: string | null;
}
export interface LensLink {
  from_utterance_id: string;
  to_utterance_id: string;
  meaning: string;
}
export interface Lens {
  id: string;
  label: string;
  source: string;
  about: string;
  /** Every part of the lens, in a fixed order. */
  parts: string[];
  steps: { utterance_id: string; part: string }[];
  links: LensLink[];
}
/** What a feeling was about, in the person's words or the therapist's title. */
export interface StoryEvent {
  /** The line with the feeling, and the line that names the event. They can be the same one. */
  utterance_id: string;
  from_utterance_id: string;
  /** Empty when nothing close by names one. */
  title: string;
  /** Who or what it was with, when the title does not say. */
  tag: string;
  feelings: StoryPoint[];
}
export interface Story {
  points: StoryPoint[];
  moments: Moment[];
  wants: Want[];
  lenses: Lens[];
  events: StoryEvent[];
}
/** The story engine on a call that is still going. Only the therapist can ask for it. */
export interface Reading {
  utterance_id: string | null;
  text: string;
  points: StoryPoint[];
  parts: [lens: string, part: string][];
  links: { lens: string; meaning: string; utterance_id: string; session_label: string; occurred_at: string; text: string }[];
  so_far: StoryPoint[];
  wants: Want[];
  /** What earlier visits hold on the matter being talked about now. */
  recall: Theme | null;
  events: StoryEvent[];
  call: CallSoFar;
  /** Open wants whose matter was named in this call: the want's line, and the matter. */
  raised: Record<string, string>;
}

/** How this call is going. Counted from what was said, with the last visit to compare. */
export interface CallSoFar {
  moving: string;
  pleasant: number;
  unpleasant: number;
  last: VisitSeen | null;
  /** What the feelings of this call are around, counted in feelings. */
  around: { label: string; unpleasant: number; pleasant: number }[];
  /** One for each kind of feeling, with how many earlier visits had it. */
  kinds: { value: string; label: string; direction: number; visits_before: number }[];
}

/** A line with the feeling on it, so that every count can be checked. */
export interface InsightLine {
  utterance_id: string;
  session_id: string;
  occurred_at: string;
  text: string;
  /** The person's own line that says what this one is about. */
  before: string | null;
  feeling: string;
  direction: number;
}
export interface VisitSeen {
  session_id: string;
  date: string;
  title: string;
  checkin: number | null;
  pleasant: number;
  unpleasant: number;
}
/** A kind of feeling, and the visits it came up in, oldest first. */
export interface KindSeen {
  label: string;
  direction: number;
  sessions: string[];
  last: InsightLine;
}
/** A person, place or matter. The counts are visits in which it came up next to a feeling. */
export interface Theme {
  key: string;
  label: string;
  unpleasant: number;
  pleasant: number;
  visits: number;
  lines: InsightLine[];
}
export interface Goal {
  title: string;
  said_at: string;
  met_at: string | null;
  /** The line it was met in, or else the line it was said in. */
  text: string;
}
/** What the visits so far say. Counts and the lines behind them, never a rating or a cause. */
export interface Insights {
  visits: VisitSeen[];
  kinds: KindSeen[];
  themes: Theme[];
  goals: Goal[];
  good_times: InsightLine[];
  plan: { title: string; body: string; shared_at: string } | null;
  to_do: { title: string; due_at: string; done: boolean }[];
  /** One sentence for each view. */
  progress: string;
  returning: string;
  around: string;
}

export interface Annotation {
  id: string;
  session_id: string;
  utterance_id: string | null;
  kind: "note" | "observation";
  body: string;
  status: "active" | "source_withdrawn";
  author_name: string;
  created_at: string;
  updated_at: string;
}
export interface SummaryItem {
  id: string;
  text: string;
  source_utterance_ids: string[];
  origin: "evidence" | "clinician";
}
export interface Summary {
  session_id: string;
  items: SummaryItem[];
  status: "draft" | "approved";
  revision: number;
  updated_at: string;
}

export interface ConsentState {
  participant_id: string;
  role: Role;
  scopes: Record<Scope, boolean>;
  version: number;
}
export interface Participant {
  user_id: string;
  display_name: string;
  role: Role;
  online: boolean;
}
export type ProcessingState = "idle" | "starting" | "active" | "paused" | "error";
export interface ProviderStatus {
  stream: Role;
  provider: "iris5" | "asr1" | "fixture";
  state: ProcessingState;
  activity: "signing" | "idle" | null;
  code: string | null;
  message: string | null;
}
export interface SessionState {
  id: string;
  label: string;
  mode: Mode;
  state: "open" | "ended";
  started_at: string;
  client: ClientRef;
  participants: Participant[];
  consents: ConsentState[];
  streams: Record<Role, ProviderStatus>;
  /** Set when someone stopped processing. Only that person can allow it again. */
  processing_hold: { user_id: string; role: Role } | null;
}

export interface SessionSummary {
  id: string;
  label: string;
  state: "open" | "ended";
  mode: Mode;
  started_at: string;
  ended_at: string | null;
  topics: string[];
  feelings: string[];
  approved_count: number;
  note_count: number;
  /** The patient lets the therapist look back at this session's lines. */
  memory_allowed: boolean;
}

export interface LiveCredentials {
  client_secret: string;
  expires_at: number | string;
  ice_servers: RTCIceServer[];
  calls_url: string;
  modality: "slr" | "asr";
}
export interface RecognitionStart {
  mode: Mode;
  stream_id: string;
  /** Present only in live mode. */
  credentials: LiveCredentials | null;
}

/** Server to browser. Every envelope carries schema_version, session_id and sequence. */
export type ServerEvent = {
  schema_version: 1;
  session_id: string;
  sequence: number;
} & (
  | { type: "snapshot"; session: SessionState; transcripts: Transcript[]; therapist: TherapistSnapshot | null }
  | { type: "session.state"; session: SessionState }
  | { type: "consent.updated"; consents: ConsentState[] }
  | { type: "transcript.updated"; transcript: Transcript }
  | { type: "transcript.removed"; utterance_id: string }
  | { type: "provider.status"; status: ProviderStatus }
  | { type: "context.updated"; status: "loading" | "ready" | "error" | "removed"; utterance_id: string; context: UtteranceContext | null }
  | { type: "retrieval.updated"; retrieval: Retrieval }
  | { type: "signal"; from: Role; payload: SignalPayload }
  | { type: "error"; code: string; message: string }
  | { type: "pong" }
);
export interface TherapistSnapshot {
  contexts: UtteranceContext[];
  retrieval: Retrieval | null;
}
export type SignalPayload =
  | { kind: "ready" }
  | { kind: "description"; description: RTCSessionDescriptionInit }
  | { kind: "candidate"; candidate: RTCIceCandidateInit | null }
  | { kind: "media"; mic: boolean; camera: boolean }
  | { kind: "bye" };

/** Browser to server. The first frame must be auth; the token never goes in the URL. */
export type ClientEvent =
  | { type: "auth"; token: string }
  | { type: "signal"; payload: SignalPayload }
  | { type: "provider.event"; stream_id: string; event: unknown }
  | { type: "provider.failed"; stream_id: string; code: string }
  | { type: "ping" };

export interface ApiError {
  error: { code: string; message: string };
}

// --- Portal ---

export type RecordKind = "meeting_note" | "prescription" | "plan";
export interface PatientRecord {
  id: string;
  client_id: string;
  meeting_id: string | null;
  meeting_title: string | null;
  kind: RecordKind;
  title: string;
  body: string;
  author_name: string;
  mine: boolean;
  /** Null while only its author can see it. */
  published_at: string | null;
  created_at: string;
  updated_at: string;
  topics: string[];
}
export interface Meeting {
  id: string;
  client: ClientRef;
  therapist_name: string;
  title: string;
  starts_at: string;
  duration_min: number;
  status: "upcoming" | "open" | "ended" | "missed" | "cancelled";
  joinable: boolean;
  session_id: string | null;
  /** The patient's own answer, 1 very hard to 5 very good. */
  checkin: number | null;
  records: PatientRecord[];
}
/** For the patient to do: set by them, or by their therapist. */
export interface Reminder {
  id: string;
  client: ClientRef;
  kind: "reminder" | "check_in";
  /** Who set it. */
  set_by: string;
  /** Set by the person reading it. */
  mine: boolean;
  title: string;
  due_at: string;
  done: boolean;
}
export interface AskAnswer {
  text: string;
  lines: RelatedRecord[];
  records: PatientRecord[];
  meetings: Meeting[];
}
