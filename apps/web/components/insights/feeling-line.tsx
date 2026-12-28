import { formatClock } from "@/lib/format";
import type { StoryPoint } from "@/lib/types";

export interface Felt {
  point: StoryPoint;
  /** Position in the call. */
  at: number;
  text: string;
}

const HEIGHT = 112;
const SHOWN = 10;
const y = (direction: number) => HEIGHT / 2 - direction * 38;
const FILL: Record<number, string> = { 1: "bg-pleasant", 0: "bg-soft", [-1]: "bg-unpleasant" };

/**
 * This call as a line: pleasant above, unpleasant below, one dot for each feeling, evenly spaced in
 * the order they came. Up and down says which side a feeling is on, never how strong it is.
 * During a call `span` is the part that was spoken so far, on the clock of the call: every feeling
 * then stands at its own minute.
 */
export function FeelingLine({ felt, span }: { felt: Felt[]; span?: { from: number; to: number } }) {
  const shown = span ? felt : felt.slice(-SHOWN);
  const x = (index: number) =>
    span ? 3 + ((shown[index].at - span.from) / Math.max(span.to - span.from, 1)) * 94 : ((index + 0.5) / Math.max(shown.length, 4)) * 100;
  return (
    <div className="grid grid-cols-[4.75rem_minmax(0,1fr)]">
      <div aria-hidden className="relative text-xs text-soft">
        <span className="absolute -translate-y-1/2" style={{ top: y(1) }}>
          Pleasant
        </span>
        <span className="absolute -translate-y-1/2" style={{ top: y(-1) }}>
          Unpleasant
        </span>
      </div>
      <div role="img" aria-label={summary(shown)} className="relative" style={{ height: HEIGHT }}>
        <svg aria-hidden viewBox={`0 0 100 ${HEIGHT}`} preserveAspectRatio="none" className="absolute inset-0 size-full">
          <line x1="0" x2="100" y1={y(0)} y2={y(0)} vectorEffect="non-scaling-stroke" className="stroke-line-strong" />
          <polyline
            points={shown.map(({ point }, index) => `${x(index)},${y(point.direction)}`).join(" ")}
            fill="none"
            strokeWidth="2"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            className="stroke-soft"
          />
        </svg>
        {shown.map(({ point }, index) => (
          <span
            key={point.utterance_id + point.value}
            aria-hidden
            title={point.value}
            className={`absolute -translate-1/2 rounded-full ring-2 ring-ground forced-colors:bg-[CanvasText] ${FILL[point.direction]} ${index === shown.length - 1 ? "size-4" : "size-2.5"}`}
            style={{ left: `${x(index)}%`, top: y(point.direction) }}
          />
        ))}
      </div>
      {span?.to ? (
        <p aria-hidden className="col-start-2 flex justify-between text-xs text-soft tabular-nums">
          <span>{formatClock(span.from)}</span>
          <span>{formatClock(span.to)}</span>
        </p>
      ) : null}
    </div>
  );
}

const summary = (felt: Felt[]) =>
  felt.length ? `Feelings in order: ${felt.map(({ point }) => point.value).join(", ")}` : "No feelings yet";
