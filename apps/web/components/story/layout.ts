import type { Evidence, LensLink, Story, StoryPoint } from "@/lib/types";

/**
 * Where every line of a story sits, for each way of looking at it. Pure, and in units of 1/16 rem, so
 * the drawing grows with the reader's text size. No position is a score: up and down only says which
 * side or group a feeling belongs to, and across is time.
 */
export type Shape = "sides" | "map" | "kinds";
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
  return shape === "map" ? moodMap(entries) : overTime(entries, shape);
}

function overTime(entries: Entry[], shape: "sides" | "kinds"): Layout {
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

/** Unpleasant to pleasant across, stirred up to quiet down. Inside a field the order is time. */
function moodMap(entries: Entry[]): Layout {
  const felt = entries.filter((entry) => entry.point);
  const across = [-1, 0, 1].map((direction) => felt.filter((entry) => entry.point!.direction === direction));
  const perRow = [4, 1, 4];
  const cell = { width: CHIP.width + 12, height: LANE + 4 };
  const rows = [1, 0, -1].map((energy) => ({
    energy,
    lanes: Math.max(...across.map((own, i) => Math.ceil(own.filter((e) => e.point!.energy === energy).length / perRow[i])), energy ? 2 : 0),
  }));
  const spots: Spot[] = [];
  const bands: Band[] = [];
  let top = 0;
  for (const { energy, lanes } of rows) {
    if (!lanes) continue;
    let left = 0;
    across.forEach((own, i) => {
      own
        .filter((entry) => entry.point!.energy === energy)
        .forEach((entry, index) =>
          spots.push({
            ...entry,
            x: left + PAD + (index % perRow[i]) * cell.width + cell.width / 2,
            y: top + PAD + (Math.floor(index / perRow[i]) + 0.5) * cell.height,
          }),
        );
      left += perRow[i] * cell.width + 2 * PAD;
    });
    const height = lanes * cell.height + 2 * PAD;
    bands.push({ label: energy === 1 ? "Stirred up" : energy ? "Quiet" : "In between", top, height });
    top += height;
  }
  const columns = ["Unpleasant", "Neither", "Pleasant"].reduce<Column[]>((found, session, i) => {
    const left = found.reduce((sum, column) => sum + column.width, 0);
    return [...found, { session, date: "", left, width: perRow[i] * cell.width + 2 * PAD }];
  }, []);
  spots.sort((a, b) => a.line.occurred_at.localeCompare(b.line.occurred_at));
  return { width: columns.reduce((sum, column) => sum + column.width, 0), height: top, spots, columns, bands };
}

/** A curve between two spots that bows away from the straight line, so parallel links stay apart. */
export function curve(a: Spot, b: Spot): string {
  const bend = Math.min(60, 14 + Math.abs(b.x - a.x) / 8);
  const middle = (a.x + b.x) / 2;
  return `M ${a.x} ${a.y} C ${middle} ${a.y - bend}, ${middle} ${b.y - bend}, ${b.x} ${b.y}`;
}
