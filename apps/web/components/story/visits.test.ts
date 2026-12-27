import { describe, expect, it } from "vitest";
import type { Evidence, Lens, Meeting, Story } from "@/lib/types";
import { compare, visitsOf, wantRows } from "./visits";

const line = (id: string, session: string, day: number) =>
  ({ utterance_id: id, session_id: session, speaker: "client", occurred_at: `2026-01-0${day}T10:00:00Z` }) as Evidence;
const evidence = [line("a", "1", 1), line("b", "1", 1), line("c", "2", 2), line("d", "3", 3)];
const point = (id: string, direction: number, origin = "said") => ({ utterance_id: id, direction, origin });
const story = {
  points: [point("a", 1), point("b", -1), point("c", -1, "suggested"), point("d", 1, "accepted")],
  moments: [{ utterance_id: "a", title: "It begins", by: "therapist" }],
} as unknown as Story;

describe("visits", () => {
  it("counts said and kept feelings, never open suggestions", () => {
    const visits = visitsOf(story, evidence, [{ session_id: "1", checkin: 2 } as Meeting]);
    expect(visits.map((visit) => [visit.pleasant, visit.unpleasant])).toEqual([[1, 1], [0, 0], [1, 0]]);
    expect(visits[0]).toMatchObject({ title: "It begins", mood: { word: "Hard" } });
    expect(visits[1].mood).toBeNull();
  });
  it("compares the same number of first and last visits", () => {
    const lens = { parts: ["x", "y"], steps: [{ utterance_id: "a", part: "x" }, { utterance_id: "b", part: "x" }, { utterance_id: "d", part: "y" }] } as Lens;
    expect(compare(lens, evidence, ["1", "2", "3"])).toEqual({
      each: 1,
      axes: [{ part: "x", earlier: 1, recent: 0 }, { part: "y", earlier: 0, recent: 1 }],
    });
  });
  it("leaves out a want whose line is not readable, and keeps an unmet one open", () => {
    const wants = [{ utterance_id: "a", title: "A", met_by: "d" }, { utterance_id: "b", title: "B", met_by: null }, { utterance_id: "z", title: "Z", met_by: null }];
    expect(wantRows(wants, evidence).map((row) => row.met?.utterance_id ?? null)).toEqual(["d", null]);
  });
});
