import { type ReactNode, useState } from "react";
import { formatClock } from "@/lib/format";
import { arc, DOT, EventKey, spot, STROKE } from "./clock-parts";
import { faceFor, type Happened, spread, turnsOf } from "./event-model";

/** Everything is placed in rem, so that the labels keep their room when the text is made larger. */
const SMALL = { ring: 5, reach: 7.65, size: 17 };
const LARGE = { ring: 8, reach: 10.25, gap: 4 };
const SHOWN = 12;

interface Props {
  events: Happened[];
  /** The part that was spoken, in milliseconds. */
  span: { from: number; to: number };
  live?: boolean;
}

/**
 * The session as a clock. Each arc is where one event was talked about, colored by the feeling, and
 * an arrow leads out of it. The face starts at the first words and is as long as the call needs.
 * Pressing an arc shows what was said there. Until one is pressed, the newest is open.
 */
export function SessionClock({ more, ...props }: Props & { more?: (event: Happened) => ReactNode }) {
  const [picked, setPicked] = useState<string | null>(null);
  const { events } = props;
  const shown = events.slice(-SHOWN);
  const now = shown.find((event) => event.id === picked) ?? shown.at(-1);
  return (
    <>
      <Small {...props} events={shown} first={events.length - shown.length + 1} picked={now?.id} onPick={setPicked} />
      <EventKey events={shown} />
      {now ? (
        <div className="mt-3 border-t border-line-strong pt-3">
          <p className="flex items-center gap-1.5 text-soft">
            <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${DOT[now.direction]}`} />
            {now.felt}
            {now === shown.at(-1) ? null : (
              <button type="button" onClick={() => setPicked(null)} className="-my-1 ml-auto min-h-8 rounded-control px-2 text-sm text-pleasant hover:bg-picked">
                Latest
              </button>
            )}
          </p>
          <p className="mt-0.5 text-lg leading-snug font-medium [overflow-wrap:anywhere]">{now.title}</p>
          <p className="mt-1 leading-snug text-soft [overflow-wrap:anywhere]">“{now.text}”</p>
          {now.unsure ? <p className="mt-1 text-sm text-amber">This caption may be misread. Worth asking.</p> : null}
          {more?.(now)}
        </div>
      ) : (
        <p className="mt-2 text-soft">Each feeling appears here, with what it was about.</p>
      )}
    </>
  );
}

/** The same clock with the names written around it. By the room there is, not by the screen, so that larger text gets the small one. */
export const WideClock = (props: Props) => (
  <div className="@container">
    <div className="@min-[42rem]:hidden">
      <SessionClock {...props} />
    </div>
    <div className="hidden @min-[42rem]:block">
      <Large {...props} />
      <EventKey events={props.events} />
    </div>
  </div>
);

const placed = ({ events, span }: Props) => {
  const face = faceFor(span.to - span.from);
  return { face, now: turnsOf({ from: span.to, to: span.to }, span, face).middle, arcs: events.map((event) => ({ event, ...turnsOf(event, span, face) })) };
};
const summary = (face: number, events: Happened[]) =>
  `Clock of ${face} minutes. ${events.length ? events.map((event) => `${event.title}: ${event.felt}`).join(". ") : "No events yet"}`;

/** The ring, its quarters, the time that has passed, and the arcs. The middle says how long once around is. */
function Face({ ring, face, now, arcs, live, picked, onPick }: ReturnType<typeof placed> & { ring: number; live: boolean; picked?: string; onPick?: (id: string) => void }) {
  const hand = spot(now, ring - 0.9);
  return (
    <>
      <circle r={ring} fill="none" strokeWidth="1" className="stroke-tray" />
      <path d={arc(0, Math.min(now, 0.9999), ring)} fill="none" strokeWidth="0.15" className="stroke-line-strong" />
      {arcs.map(({ event, from, to }) => (
        <path
          key={event.id}
          d={arc(from, to, ring)}
          fill="none"
          strokeWidth={picked === event.id ? 1.7 : 1}
          onClick={() => onPick?.(event.id)}
          className={`transition-[stroke-width] duration-150 ${STROKE[event.direction]} ${onPick ? "cursor-pointer" : ""} forced-colors:stroke-[CanvasText]`}
        />
      ))}
      {[0, 1, 2, 3].map((quarter) => {
        const at = spot(quarter / 4, ring - 1.35);
        const minutes = (face / 4) * quarter;
        return (
          <text key={quarter} x={at.x} y={at.y} textAnchor="middle" dominantBaseline="central" fontSize="0.75" className="fill-soft tabular-nums">
            {!quarter ? `${face} min` : Number.isInteger(minutes) ? minutes : formatClock(minutes * 60_000)}
          </text>
        );
      })}
      {live ? (
        <>
          <line x2={hand.x} y2={hand.y} strokeWidth="0.13" strokeLinecap="round" className="stroke-soft" />
          <circle r="0.25" className="fill-soft" />
        </>
      ) : null}
    </>
  );
}

/** Straight out of the arc, then across to the label. The head points at the label. */
function Arrow({ points, direction }: { points: { x: number; y: number }[]; direction: number }) {
  const [before, end] = points.slice(-2);
  const angle = Math.atan2(end.y - before.y, end.x - before.x);
  const wing = (turn: number) => `${end.x - Math.cos(angle + turn) * 0.5} ${end.y - Math.sin(angle + turn) * 0.5}`;
  return (
    <g fill="none" strokeWidth="0.11" strokeLinecap="round" strokeLinejoin="round" className={`${STROKE[direction]} forced-colors:stroke-[CanvasText]`}>
      <polyline points={points.map(({ x, y }) => `${x},${y}`).join(" ")} />
      <path d={`M${wing(0.5)}L${end.x} ${end.y}L${wing(-0.5)}`} />
    </g>
  );
}

function Small({ first, live = false, picked, onPick, ...props }: Props & { first: number; picked?: string; onPick: (id: string) => void }) {
  const clock = placed(props);
  const { ring, reach, size } = SMALL;
  // Numbers sit on a circle of their own, a thirteenth of a turn apart at least.
  const seats = spread(clock.arcs.map(({ middle }) => middle), 1 / 13, 0, 12 / 13);
  return (
    <div role="group" aria-label={summary(clock.face, props.events)} className="relative mx-auto mb-2 aspect-square max-w-full" style={{ width: `${size}rem` }}>
      <svg aria-hidden viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`} className="absolute inset-0 size-full">
        <Face {...clock} ring={ring} live={live} picked={picked} onPick={onPick} />
        {clock.arcs.map(({ event, middle }, index) => (
          <Arrow key={event.id} direction={event.direction} points={[spot(middle, ring + 0.6), spot(seats[index], reach - 0.85)]} />
        ))}
      </svg>
      {clock.arcs.map(({ event }, index) => {
        const at = spot(seats[index], reach);
        return (
          <button
            key={event.id}
            type="button"
            aria-pressed={event.id === picked}
            aria-label={`${first + index}, ${event.title}: ${event.felt}`}
            onClick={() => onPick(event.id)}
            className={`absolute grid size-6 -translate-1/2 place-content-center rounded-full text-sm font-semibold text-ground tabular-nums forced-colors:border ${DOT[event.direction]} ${event.id === picked ? "outline-2 outline-offset-2 outline-current [outline-color:var(--soft)]" : ""}`}
            style={{ left: `${50 + (at.x / size) * 100}%`, top: `${50 + (at.y / size) * 100}%` }}
          >
            {first + index}
          </button>
        );
      })}
    </div>
  );
}

function Large({ live = false, ...props }: Props) {
  const clock = placed(props);
  const { ring, reach, gap } = LARGE;
  const right = clock.arcs.filter(({ middle }) => middle < 0.5);
  // The left side is read from the bottom up, so that the names follow the clock.
  const left = clock.arcs.filter(({ middle }) => middle >= 0.5).toReversed();
  const height = Math.max(ring * 2 + 4, Math.max(right.length, left.length) * gap + 1);
  const edge = height / 2 - gap / 2;
  const rows = [right, left].flatMap((side, index) => {
    const seats = spread(side.map(({ middle }) => spot(middle, ring + 1).y), gap, -edge, edge);
    return side.map((arc, row) => ({ ...arc, sign: index ? -1 : 1, seat: seats[row] }));
  });
  return (
    <div role="group" aria-label={summary(clock.face, props.events)} className="relative" style={{ height: `${height}rem` }}>
      <svg
        aria-hidden
        viewBox={`${-reach - 1.25} ${-height / 2} ${(reach + 1.25) * 2} ${height}`}
        className="absolute inset-y-0 left-1/2 -translate-x-1/2"
        style={{ width: `${(reach + 1.25) * 2}rem`, height: `${height}rem` }}
      >
        <Face {...clock} ring={ring} live={live} />
        {rows.map(({ event, middle, sign, seat }) => (
          <Arrow key={event.id} direction={event.direction} points={[spot(middle, ring + 0.6), { x: sign * reach, y: seat }, { x: sign * (reach + 1), y: seat }]} />
        ))}
      </svg>
      <ol>
        {rows
          .toSorted((a, b) => a.middle - b.middle)
          .map(({ event, sign, seat }) => (
            <li
              key={event.id}
              className={`absolute flex -translate-y-1/2 flex-col justify-center ${sign < 0 ? "left-0 items-end text-right" : "right-0"}`}
              style={{ top: `${height / 2 + seat}rem`, width: `calc(50% - ${reach + 1.5}rem)` }}
            >
              <a href={`#${event.id}`} className="line-clamp-2 leading-snug font-medium underline-offset-4 [overflow-wrap:anywhere] hover:underline">
                {event.title}
              </a>
              <span className="flex items-center gap-1.5 text-sm text-soft">
                <span aria-hidden className={`size-2 shrink-0 rounded-full ${DOT[event.direction]}`} />
                {event.felt}
              </span>
            </li>
          ))}
      </ol>
    </div>
  );
}
