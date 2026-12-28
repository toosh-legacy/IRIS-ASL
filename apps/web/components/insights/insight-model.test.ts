import { expect, it } from "vitest";
import type { ContextItem, Transcript } from "@/lib/types";
import { type ContextEntry, topics } from "./insight-model";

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
  expect(topics(lines, { a: ready("a", [feeling("relieved")]) }).at(-1)?.topic).toBe("Work");
  expect(topics(lines, {}).at(-1)?.topic).toBeUndefined();
});

it("passes over a line whose words changed after it was read", () => {
  expect(topics([line("a", 1, "I felt tired.")], { a: ready("a", [feeling("relieved")]) }).at(-1)?.topic).toBeUndefined();
});

it("keeps the last topic while the newest line is being read", () => {
  const lines = [line("a", 1, "I felt relieved."), line("b", 2, "Then we talked.")];
  expect(topics(lines, { a: ready("a", [feeling("relieved")]) }).at(-1)?.topic).toBe("Work");
});

it("keeps the order and the start of each topic, and joins lines on the same one", () => {
  const about = (id: string, topic: string): ContextEntry => {
    const entry = ready(id, []);
    return { ...entry, context: { ...entry.context!, topic } };
  };
  const lines = [line("a", 1, "x"), line("b", 2, "x"), line("c", 3, "x"), line("d", 4, "x")];
  const contexts = { a: about("a", "Work"), b: about("b", "Work"), c: about("c", "Family"), d: about("d", "Work") };
  expect(topics(lines.toReversed(), contexts)).toEqual([
    { topic: "Work", since: 1 },
    { topic: "Family", since: 3 },
    { topic: "Work", since: 4 },
  ]);
});
