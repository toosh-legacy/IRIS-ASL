import { expect, it } from "vitest";
import type { StoryEvent, StoryPoint, Transcript } from "@/lib/types";
import { faceFor, happenings, spread, turnsOf } from "./event-model";

const line = (id: string, from: number, to: number) => ({ utterance_id: id, t_start_ms: from, t_end_ms: to }) as Transcript;
const feel = (value: string, direction: number) => ({ value, direction }) as StoryPoint;
const event = (extra: Partial<StoryEvent>): StoryEvent => ({ utterance_id: "b", from_utterance_id: "a", title: "Sent it", tag: "", feelings: [feel("Proud", 1)], ...extra });

it("runs from the line that names an event to the end of the feeling", () => {
  const lines = [line("a", 10, 20), line("b", 30, 40)];
  expect(happenings([event({ tag: "Email" })], lines)[0]).toMatchObject({ title: "Email: Sent it", from: 10, to: 40, direction: 1 });
  expect(happenings([event({ title: "", feelings: [feel("Proud", 1), feel("Scared", -1)] })], lines)[0]).toMatchObject({ title: "Not named", felt: "Proud, Scared", direction: 0 });
  expect(happenings([event({ utterance_id: "gone" })], lines)).toEqual([]);
});

it("picks the smallest face the call fits on", () => {
  expect([4, 5, 20, 50, 61, 130].map((minutes) => faceFor(minutes * 60_000))).toEqual([5, 5, 30, 60, 90, 180]);
});

it("keeps labels apart, in order and inside", () => {
  expect(spread([10, 11, 50], 10, 0, 100)).toEqual([10, 20, 50]);
  expect(spread([95, 96, 97], 10, 0, 100)).toEqual([80, 90, 100]);
});

it("widens a short event around its middle, and never past the top", () => {
  const { middle, from, to } = turnsOf({ from: 150_000, to: 150_000 }, { from: 0, to: 300_000 }, 5, 0.1);
  expect([middle, from, to]).toEqual([0.5, 0.45, 0.55]);
  expect(turnsOf({ from: 0, to: 1 }, { from: 0, to: 300_000 }, 5).from).toBe(0);
});
