import { expect, it } from "vitest";
import type { ContextItem, Transcript } from "@/lib/types";
import { type ContextEntry, currentTopic } from "./insight-model";

const line = (id: string, at: number, text: string, extra: Partial<Transcript> = {}): Transcript => ({
  session_id: "s",
  stream_id: "st",
  utterance_id: id,
  revision: 1,
  speaker: "client",
  speaker_name: "Jordan",
  source_language: "ase",
  translation_language: "en",
  t_start_ms: at,
  t_end_ms: at + 1,
  text,
  state: "settled",
  verification: "unreviewed",
  provider: "fixture",
  source_clip_available: false,
  persisted: false,
  ...extra,
});
const feeling = (span: string, extra: Partial<ContextItem> = {}): ContextItem => ({
  id: span,
  kind: "reported_feeling",
  value: span,
  subject: "client",
  time_context: "today",
  source_span: span,
  origin: "fixture",
  verification: "candidate",
  ...extra,
});
const ready = (id: string, items: ContextItem[]): ContextEntry => ({
  status: "ready",
  context: {
    utterance_id: id,
    source_revision: 1,
    topic: "Work",
    items,
    needs_clarification: false,
    clarification_reason: null,
  },
});

it("names the topic of the signer's newest finished line", () => {
  const lines = [
    line("a", 1, "I felt relieved."),
    line("b", 2, "I felt", { state: "provisional" }),
    line("c", 3, "I felt sad.", { speaker: "therapist" }),
  ];
  expect(currentTopic(lines, { a: ready("a", [feeling("relieved")]) })).toBe("Work");
  expect(currentTopic(lines, {})).toBeNull();
});

it("passes over a line whose words changed after it was read", () => {
  expect(currentTopic([line("a", 1, "I felt tired.")], { a: ready("a", [feeling("relieved")]) })).toBeNull();
});

it("keeps the last topic while the newest line is being read", () => {
  const lines = [line("a", 1, "I felt relieved."), line("b", 2, "Then we talked.")];
  expect(currentTopic(lines, { a: ready("a", [feeling("relieved")]) })).toBe("Work");
});
