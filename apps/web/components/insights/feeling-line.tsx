import type { Visit } from "@/components/story/visits";
import type { StoryPoint } from "@/lib/types";
import { formatDate } from "@/components/evidence/format";

export interface Felt {
  point: StoryPoint;
  /** Position in the call. */
  at: number;
  text: string;
}

const HEIGHT = 112;
const SHOWN = 10;
const y = (direction: number) => HEIGHT / 2 - direction * 38;
const FILL: Record<number, string> = { 1: "bg-mint", 0: "bg-mist", [-1]: "bg-amber" };

/**
 * This call as a line: pleasant above, unpleasant below, one dot for each feeling, evenly spaced in
 * the order they came. Up and down says which side a feeling is on, never how strong it is.
 */
export function FeelingLine({ felt }: { felt: Felt[] }) {
  const shown = felt.slice(-SHOWN);
  const x = (index: number) => ((index + 0.5) / Math.max(shown.length, 4)) * 100;
  return (
    <div className="grid grid-cols-[4.75rem_minmax(0,1fr)]">
      <div aria-hidden className="relative text-xs text-mist">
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
            className="stroke-paper"
          />
        </svg>
        {shown.map(({ point }, index) => (
          <span
            key={point.utterance_id + point.value}
            aria-hidden
            title={point.value}
            className={`absolute -translate-1/2 rounded-full ring-2 ring-panel-2 forced-colors:bg-[CanvasText] ${FILL[point.direction]} ${index === shown.length - 1 ? "size-4" : "size-2.5"}`}
            style={{ left: `${x(index)}%`, top: y(point.direction) }}
          />
        ))}
      </div>
    </div>
  );
}
const summary = (felt: Felt[]) =>
  felt.length ? `Feelings in order: ${felt.map(({ point }) => point.value).join(", ")}` : "No feelings yet";

/** How many lines named a pleasant feeling, up, and an unpleasant one, down, in each visit. */
export function VisitBars({ visits }: { visits: Visit[] }) {
  const most = Math.max(1, ...visits.flatMap((visit) => [visit.pleasant, visit.unpleasant]));
  const tall = (count: number) => `${(count / most) * 100}%`;
  return (
    <>
      <ol aria-label="Pleasant and unpleasant feelings in each visit" className="flex h-32 gap-1">
        {visits.map((visit) => (
          <li key={visit.session} title={visit.title} className="flex min-w-0 flex-1 flex-col">
            <span className="sr-only">
              {formatDate(visit.date)}: {visit.pleasant} pleasant, {visit.unpleasant} unpleasant
            </span>
            <span aria-hidden className="flex flex-1 items-end justify-center">
              <span className="w-full max-w-4 rounded-t-sm bg-mint forced-colors:bg-[CanvasText]" style={{ height: tall(visit.pleasant) }} />
            </span>
            <span aria-hidden className="flex flex-1 items-start justify-center border-t border-line-strong">
              <span className="w-full max-w-4 rounded-b-sm bg-amber forced-colors:bg-[GrayText]" style={{ height: tall(visit.unpleasant) }} />
            </span>
          </li>
        ))}
      </ol>
      <p aria-hidden className="mt-2 flex gap-4 text-sm">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-mint" />
          Pleasant
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-amber" />
          Unpleasant
        </span>
      </p>
    </>
  );
}
