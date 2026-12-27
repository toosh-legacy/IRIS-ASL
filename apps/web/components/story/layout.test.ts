import { expect, test } from "vitest";
import type { Evidence, Story, StoryPoint } from "@/lib/types";
import { arrange, CHIP, entriesOf } from "./layout";

const line = (id: string, session: string, day: number) =>
  ({ utterance_id: id, session_id: session, occurred_at: `2026-10-${String(day).padStart(2, "0")}T10:00:00Z`, speaker: "client", text: id }) as Evidence;
const point = (id: string, direction: number, energy: number) =>
  ({ utterance_id: id, label: `${direction}/${energy}`, direction, energy, value: id, origin: "said" }) as StoryPoint;

const lines = Array.from({ length: 24 }, (_, i) => line(`l${i}`, i < 14 ? "a" : "b", i + 1));
const story: Story = {
  points: lines.slice(0, 20).map((l, i) => point(l.utterance_id, (i % 3) - 1, i % 2 ? 1 : -1)),
  moments: [{ utterance_id: "l20", title: "A named moment", by: "therapist" }],
  wants: [],
  lenses: [],
};
const entries = entriesOf(story, lines, [{ from_utterance_id: "l21", to_utterance_id: "l0", meaning: "x" }]);

test("a story keeps lines with a feeling, a moment or a link, and leaves the rest out", () => {
  expect(entries).toHaveLength(22);
});

test.each(["sides", "kinds", "map"] as const)("no two chips touch in the %s view, and all fit", (shape) => {
  const { spots, width, height } = arrange(shape, entries);
  const chips = spots.filter((spot) => spot.point);
  expect(chips).toHaveLength(20);
  for (const a of chips) {
    expect(a.x - CHIP.width / 2).toBeGreaterThanOrEqual(0);
    expect(a.x + CHIP.width / 2).toBeLessThanOrEqual(width);
    expect(a.y + CHIP.height / 2).toBeLessThanOrEqual(height);
    for (const b of chips)
      if (a !== b) expect(Math.abs(a.x - b.x) >= CHIP.width || Math.abs(a.y - b.y) >= CHIP.height).toBe(true);
  }
});

test("pleasant feelings sit above unpleasant ones, and time runs across", () => {
  const { spots } = arrange("sides", entries);
  const ys = (direction: number) => spots.filter((s) => s.point?.direction === direction).map((s) => s.y);
  expect(Math.max(...ys(1))).toBeLessThan(Math.min(...ys(-1)));
  const at = (id: string) => spots.find((s) => s.id === id)!.x;
  expect(at("l0")).toBeLessThan(at("l13"));
  expect(at("l13")).toBeLessThan(at("l14"));
});
