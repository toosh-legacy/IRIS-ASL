import type { ContextItem, ContextKind, EdgeKind, Evidence, NodeKind, TimeContext, Transcript } from "@/lib/types";

/** One date style everywhere. The day is the reader's local day. */
export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Date not recorded";
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** Position inside a session, for example 5:12 or 1:02:09. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}` : `${minutes}:${seconds}`;
}

export const KIND_LABEL: Record<ContextKind, string> = {
  situation: "Situation",
  reported_feeling: "Reported feeling",
  reported_thought: "Reported thought",
  reported_action: "Reported action",
  reported_sensation: "Reported sensation",
  patient_goal: "Stated goal",
};

export const NODE_LABEL: Record<NodeKind, string> = {
  session: "Session",
  utterance: "Exact words",
  topic: "Topic",
  experience: "Situation",
  reported_feeling: "Reported feeling",
  reported_action: "Reported action",
  reported_thought: "Reported thought",
  reported_sensation: "Reported sensation",
  patient_goal: "Stated goal",
  clinician_observation: "Therapist observation",
};

/** Reads as "source, label, target". None of these may suggest a cause. */
export const EDGE_LABEL: Record<EdgeKind, string> = {
  mentioned_in: "said in",
  has_topic: "is about",
  reports_feeling: "reports feeling",
  reports_action: "reports action",
  describes_experience: "describes",
  related_topic: "shares a topic with",
  chronologically_precedes: "came before",
  references_goal: "mentions goal",
};

const TIME_LABEL: Record<TimeContext, string> = {
  current: "about now",
  today: "about today",
  past: "about the past",
  future: "about the future",
  hypothetical: "hypothetical",
  unknown: "time not stated",
};
export const timeLabel = (time: TimeContext) => TIME_LABEL[time];

/** Heading for a feeling. A past feeling must never read as a present one. */
export function feelingHeading(time: TimeContext): string {
  switch (time) {
    case "today":
      return "Reported today";
    case "current":
      return "Reported now";
    case "past":
      return "Reported past feeling";
    case "future":
      return "Expected feeling, as reported";
    case "hypothetical":
      return "Hypothetical feeling, as reported";
    default:
      return "Reported, time not stated";
  }
}

export function verificationLabel(record: Pick<Evidence, "verification" | "corrected">): string {
  if (record.verification === "rejected") return "Withdrawn by signer";
  if (record.corrected) return "Corrected by signer";
  return record.verification === "confirmed" ? "Confirmed by signer" : "Not reviewed";
}

export interface QuotePart {
  text: string;
  marked: boolean;
}
/** Splits a quote around the exact spans its context items cite. Spans that are not verbatim are ignored. */
export function markSpans(text: string, spans: string[]): QuotePart[] {
  const covered = new Array<boolean>(text.length).fill(false);
  for (const span of spans) {
    const at = span ? text.indexOf(span) : -1;
    if (at >= 0) covered.fill(true, at, at + span.length);
  }
  const parts: QuotePart[] = [];
  for (let start = 0; start < text.length;) {
    let end = start + 1;
    while (end < text.length && covered[end] === covered[start]) end++;
    parts.push({ text: text.slice(start, end), marked: covered[start] });
    start = end;
  }
  return parts;
}

export function transcriptToEvidence(
  line: Transcript,
  session: { label: string; started_at: string },
  context?: { topic: string | null; items: ContextItem[] } | null,
): Evidence {
  return {
    utterance_id: line.utterance_id,
    session_id: line.session_id,
    session_label: session.label,
    occurred_at: session.started_at,
    t_start_ms: line.t_start_ms,
    speaker: line.speaker,
    text: line.text,
    revision: line.revision,
    topic: context?.topic ?? null,
    verification: line.verification,
    corrected: line.state === "corrected",
    source_clip_available: line.source_clip_available,
    items: context?.items ?? [],
  };
}
