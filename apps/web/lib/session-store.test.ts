import { describe, expect, it } from "vitest";
import { emptyView, reconnectDelay, reduceEvent, upsertTranscript, type SessionView } from "./session-store";
import type { ServerEvent, SessionState, Transcript, UtteranceContext } from "./types";

const line = (id: string, patch: Partial<Transcript> = {}) =>
  ({
    utterance_id: id,
    revision: 1,
    t_start_ms: 0,
    text: "I felt",
    state: "provisional",
    verification: "unreviewed",
    ...patch,
  }) as Transcript;
const context = (id: string, source_revision: number) =>
  ({ utterance_id: id, source_revision, topic: null, items: [] }) as unknown as UtteranceContext;
const session = { id: "s", consents: [], streams: { client: { stream: "client", state: "idle" } } } as unknown as SessionState;

type Body = ServerEvent extends infer E ? (E extends ServerEvent ? Omit<E, "schema_version" | "session_id" | "sequence"> : never) : never;
const event = (sequence: number, body: Body) => ({ schema_version: 1, session_id: "s", sequence, ...body }) as ServerEvent;
const play = (...events: ServerEvent[]) => events.reduce<SessionView>(reduceEvent, emptyView);
const snapshot = (sequence: number, transcripts: Transcript[] = []) =>
  event(sequence, { type: "snapshot", session, transcripts, therapist: null });

describe("transcripts", () => {
  it("updates a line in place instead of appending each snapshot", () => {
    const view = play(
      snapshot(1),
      event(2, { type: "transcript.updated", transcript: line("a") }),
      event(3, { type: "transcript.updated", transcript: line("b", { t_start_ms: 900 }) }),
      event(4, { type: "transcript.updated", transcript: line("a", { revision: 2, text: "I felt relief" }) }),
    );
    expect(view.transcripts.map((item) => [item.utterance_id, item.text])).toEqual([
      ["a", "I felt relief"],
      ["b", "I felt"],
    ]);
  });

  it("puts a line that started earlier before the ones already shown", () => {
    const view = upsertTranscript(play(snapshot(1, [line("b", { t_start_ms: 500 })])), line("a", { t_start_ms: 100 }));
    expect(view.transcripts.map((item) => item.utterance_id)).toEqual(["a", "b"]);
  });

  it("rejects an older revision and accepts the same one with new flags", () => {
    const start = play(snapshot(1, [line("a", { revision: 3, text: "new", state: "settled" })]));
    expect(upsertTranscript(start, line("a", { revision: 2, text: "old" }))).toBe(start);
    const confirmed = line("a", { revision: 3, text: "new", state: "settled", verification: "confirmed" });
    expect(upsertTranscript(start, confirmed).transcripts[0].verification).toBe("confirmed");
  });

  it("removes a line and never lets a late update bring it back", () => {
    const view = play(
      snapshot(1, [line("a")]),
      event(2, { type: "transcript.removed", utterance_id: "a" }),
      event(3, { type: "transcript.updated", transcript: line("a", { revision: 9 }) }),
    );
    expect(view.transcripts).toEqual([]);
  });
});

describe("sequence", () => {
  it("drops events at or below the last sequence and tolerates gaps", () => {
    const view = play(
      snapshot(5),
      event(5, { type: "transcript.updated", transcript: line("late") }),
      event(40, { type: "transcript.updated", transcript: line("a") }),
      event(12, { type: "transcript.removed", utterance_id: "a" }),
    );
    expect(view.transcripts.map((item) => item.utterance_id)).toEqual(["a"]);
    expect(view.lastSequence).toBe(40);
  });

  it("accepts a new snapshot whatever its number, because the server may have restarted", () => {
    const view = play(snapshot(90, [line("a")]), snapshot(2, [line("b")]));
    expect(view.lastSequence).toBe(2);
    expect(view.transcripts.map((item) => item.utterance_id)).toEqual(["b"]);
  });

  it("does not move the cursor for signals", () => {
    const view = play(snapshot(1), event(7, { type: "signal", from: "client", payload: { kind: "ready" } }));
    expect(view.lastSequence).toBe(1);
  });
});

describe("derived context", () => {
  const ready = (sequence: number, revision: number) =>
    event(sequence, { type: "context.updated", status: "ready", utterance_id: "a", context: context("a", revision) });

  it("is out of date as soon as the words change", () => {
    const view = play(
      snapshot(1, [line("a", { state: "settled" })]),
      ready(2, 1),
      event(3, {
        type: "retrieval.updated",
        retrieval: { for_utterance_id: "a", source_revision: 1, ranking_mode: "lexical", results: [] },
      }),
      event(4, { type: "transcript.updated", transcript: line("a", { revision: 2, state: "corrected", text: "Better" }) }),
      ready(5, 1),
    );
    expect(view.contexts.a).toEqual({ status: "loading", context: null });
    expect(view.retrieval).toBeNull();
  });

  it("goes away with a retracted line", () => {
    const view = play(
      snapshot(1, [line("a", { state: "settled" })]),
      ready(2, 1),
      event(3, { type: "transcript.updated", transcript: line("a", { revision: 2, state: "retracted", text: "" }) }),
      ready(4, 2),
    );
    expect(view.contexts).toEqual({});
  });
});

it("updates one stream without touching the other", () => {
  const status = { stream: "client", provider: "fixture", state: "active", activity: null, code: null, message: null } as const;
  expect(play(snapshot(1), event(2, { type: "provider.status", status })).session?.streams.client.state).toBe("active");
});

it("backs off exponentially up to a cap", () => {
  expect(reconnectDelay(0, 0.5)).toBe(500);
  expect(reconnectDelay(3, 0.5)).toBe(4000);
  expect(reconnectDelay(30, 1)).toBe(12_500);
});
