import type { Evidence, LensLink, Story, StoryPoint } from "@/lib/types";

/**
 * Where every line of a story sits, for each way of looking at it. Pure, and in units of 1/16 rem, so
 * the drawing grows with the reader's text size. No position is a score: up and down only says which
 * side or group a feeling belongs to, and across is time.
 */
export type Shape = "sides" | "kinds";
export interface Spot {
  id: string;
  line: Evidence;
  /** The feeling shown on the chip. Lines without one are small dots. */
  point: StoryPoint | null;
  x: number;
  y: number;
}
export interface Column {
  session: string;
  date: string;
  left: number;
  width: number;
}
export interface Band {
  label: string;
  top: number;
  height: number;
}
export interface Layout {
  width: number;
  height: number;
  spots: Spot[];
  columns: Column[];
  bands: Band[];
}

export const CHIP = { width: 116, height: 28 };
const SLOT = 40;
const LANE = 36;
const PAD = 14;
const COLUMN = 212;
const NONE = "No feeling said";

/** One entry per line: those with a feeling, those the lens joins, and the named moments. */
export function entriesOf(story: Story, lines: Evidence[], links: LensLink[]) {
  const wanted = new Set([
    ...story.points.map((point) => point.utterance_id),
    ...story.moments.map((moment) => moment.utterance_id),
    ...links.flatMap((link) => [link.from_utterance_id, link.to_utterance_id]),
  ]);
  const first = new Map<string, StoryPoint>();
  for (const point of story.points) if (!first.has(point.utterance_id)) first.set(point.utterance_id, point);
  return lines
    .filter((line) => line.speaker === "client" && wanted.has(line.utterance_id))
    .map((line) => ({ id: line.utterance_id, line, point: first.get(line.utterance_id) ?? null }));
}
type Entry = ReturnType<typeof entriesOf>[number];

export function arrange(shape: Shape, entries: Entry[]): Layout {
  const columns: Column[] = [];
  const x = new Map<string, number>();
  let left = 0;
  for (const session of new Set(entries.map((entry) => entry.line.session_id))) {
    const own = entries.filter((entry) => entry.line.session_id === session);
    const width = Math.max(COLUMN, own.length * SLOT + CHIP.width - SLOT + PAD);
    const step = (width - CHIP.width - PAD) / Math.max(own.length - 1, 1);
    own.forEach((entry, index) => x.set(entry.id, left + (CHIP.width + PAD) / 2 + (own.length > 1 ? index * step : 0)));
    columns.push({ session, date: own[0].line.occurred_at, left, width });
    left += width;
  }

  const groups =
    shape === "sides"
      ? [
          { label: "Pleasant", up: true, holds: (e: Entry) => e.point?.direction === 1 },
          { label: "Neither", up: false, holds: (e: Entry) => !e.point || e.point.direction === 0 },
          { label: "Unpleasant", up: false, holds: (e: Entry) => e.point?.direction === -1 },
        ]
      : [
          ...kinds(entries).map((label) => ({ label, up: false, holds: (e: Entry) => e.point?.label === label })),
          { label: NONE, up: false, holds: (e: Entry) => !e.point },
        ];
  const bands: Band[] = [];
  const spots: Spot[] = [];
  let top = 0;
  for (const { label, up, holds } of groups) {
    const own = entries.filter(holds);
    if (!own.length && shape === "kinds") continue;
    // Each chip takes the first lane where it touches nobody.
    const ends: number[] = [];
    const lanes = own.map((entry) => {
      const half = (entry.point ? CHIP.width : 24) / 2 + 4;
      const at = x.get(entry.id)!;
      const free = ends.findIndex((end) => end <= at - half);
      const lane = free === -1 ? ends.length : free;
      ends[lane] = at + half;
      return lane;
    });
    const count = Math.max(ends.length, 1);
    const height = count * LANE + PAD;
    own.forEach((entry, index) => {
      // On the pleasant side the lanes fill from the middle outwards, like the unpleasant one.
      const lane = up ? count - 1 - lanes[index] : lanes[index];
      spots.push({ ...entry, x: x.get(entry.id)!, y: top + PAD / 2 + (lane + 0.5) * LANE });
    });
    bands.push({ label, top, height });
    top += height;
  }
  spots.sort((a, b) => a.x - b.x);
  return { width: left, height: top, spots, columns, bands };
}

/** Kinds of feeling: pleasant ones first, and within a side the most frequent first. */
function kinds(entries: Entry[]): string[] {
  const seen = new Map<string, { direction: number; count: number }>();
  for (const { point } of entries)
    if (point) seen.set(point.label, { direction: point.direction, count: (seen.get(point.label)?.count ?? 0) + 1 });
  return [...seen].sort(([, a], [, b]) => b.direction - a.direction || b.count - a.count).map(([label]) => label);
}

/** A curve between two spots that bows away from the straight line, so parallel links stay apart. */
export function curve(a: Spot, b: Spot): string {
  const bend = Math.min(60, 14 + Math.abs(b.x - a.x) / 8);
  const middle = (a.x + b.x) / 2;
  return `M ${a.x} ${a.y} C ${middle} ${a.y - bend}, ${middle} ${b.y - bend}, ${b.x} ${b.y}`;
}
