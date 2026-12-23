import { expect, it } from "vitest";
import type { ContextItem, Transcript } from "@/lib/types";
import { type ContextEntry, currentInsight, earlierFeeling } from "./insight-model";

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
  clarification_requested: false,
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

it("ignores unfinished captions and the therapist's own lines", () => {
  const lines = [
    line("a", 1, "I felt relieved."),
    line("b", 2, "I felt", { state: "provisional" }),
    line("c", 3, "I felt sad.", { speaker: "therapist" }),
  ];
  expect(currentInsight(lines, { a: ready("a", [feeling("relieved")]) }).line?.utterance_id).toBe("a");
});

it("drops a feeling whose words a correction removed", () => {
  const insight = currentInsight([line("a", 1, "I felt tired.")], { a: ready("a", [feeling("relieved")]) });
  expect(insight).toMatchObject({ items: [], topic: null, status: "updating" });
});

it("keeps showing the last line it has read while the newest is being read", () => {
  const lines = [line("a", 1, "I felt relieved."), line("b", 2, "Then we talked.")];
  const insight = currentInsight(lines, { a: ready("a", [feeling("relieved")]) });
  expect(insight.status).toBe("updating");
  expect(insight.line?.utterance_id).toBe("a");
});

it("takes an earlier feeling only from the signer, about themselves, and not imagined", () => {
  const lines = [
    line("a", 1, "I felt relieved."),
    line("b", 2, "He was nervous."),
    line("c", 3, "I would be angry."),
    line("d", 4, "The end."),
  ];
  const contexts = {
    a: ready("a", [feeling("relieved")]),
    b: ready("b", [feeling("nervous", { subject: "other" })]),
    c: ready("c", [feeling("angry", { time_context: "hypothetical" })]),
  };
  expect(earlierFeeling(lines, contexts)?.item.value).toBe("relieved");
  expect(earlierFeeling([lines[1], lines[3]], contexts)).toBeNull();
});
