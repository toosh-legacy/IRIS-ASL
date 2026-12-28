import { formatClock } from "@/lib/format";
import { faceFor, type Happened, spread } from "./event-model";
import { DOT, EventKey, EventList, STROKE } from "./events";

/** Everything is placed in rem, so that the labels keep their room when the text is made larger. */
const SMALL = { ring: 4.25, reach: 6.25, size: 14 };
const LARGE = { ring: 8, reach: 10.25, gap: 4 };
const SHOWN = 12;

const spot = (turn: number, radius: number) => ({ x: Math.sin(turn * 2 * Math.PI) * radius, y: -Math.cos(turn * 2 * Math.PI) * radius });
const path = (from: number, to: number, radius: number) => {
  const [a, b] = [spot(from, radius), spot(to, radius)];
  return `M${a.x} ${a.y}A${radius} ${radius} 0 ${to - from > 0.5 ? 1 : 0} 1 ${b.x} ${b.y}`;
};

interface Props {
  events: Happened[];
  /** The part that was spoken, in milliseconds. */
  span: { from: number; to: number };
  live?: boolean;
}

/**
 * The session as a clock. Each arc is where one event was talked about, colored by the feeling, and
 * its arrow leads to the name. The face starts at the first words and is as long as the call needs.
 * `wide` writes the names around the clock where there is room. Otherwise the arrows carry numbers
 * and the names are listed under it.
 */
export function SessionClock({ wide = false, ...props }: Props & { wide?: boolean }) {
  const { events } = props;
  const shown = events.slice(-SHOWN);
  const first = events.length - shown.length + 1;
  const small = (
    <>
      <Small {...props} events={shown} first={first} />
      <EventKey events={shown} />
      <div className="mt-3">
        <EventList events={shown} first={first} numbers />
      </div>
    </>
  );
  if (!wide) return small;
  return (
    // By the room there is, not by the screen, so that larger text gets the list.
    <div className="@container">
      <div className="@min-[42rem]:hidden">{small}</div>
      <div className="hidden @min-[42rem]:block">
        <Large {...props} />
        <EventKey events={events} />
      </div>
    </div>
  );
}

const placed = ({ events, span }: Props) => {
  const face = faceFor(span.to - span.from);
  const turn = (at: number) => (at - span.from) / (face * 60_000);
  return {
    face,
    now: turn(span.to),
    arcs: events.map((event) => {
      // A short event still gets an arc wide enough to see.
      const middle = (turn(event.from) + turn(event.to)) / 2;
      const half = Math.max(turn(event.to) - turn(event.from), 0.02) / 2;
      return { event, middle, from: Math.max(0, middle - half), to: Math.min(0.9999, middle + half) };
    }),
  };
};
const summary = (face: number, events: Happened[]) =>
  `Clock of ${face} minutes. ${events.length ? events.map((event) => `${event.title}: ${event.felt}`).join(". ") : "No events yet"}`;

/** The ring, its quarters, the time that has passed, and the arcs. The middle says how long once around is. */
function Face({ ring, face, now, arcs, live }: ReturnType<typeof placed> & { ring: number; live: boolean }) {
  const hand = spot(now, ring - 0.9);
  return (
    <>
      <circle r={ring} fill="none" strokeWidth="1" className="stroke-tray" />
      <path d={path(0, Math.min(now, 0.9999), ring)} fill="none" strokeWidth="0.15" className="stroke-line-strong" />
      {arcs.map(({ event, from, to }) => (
        <path key={event.id} d={path(from, to, ring)} fill="none" strokeWidth="1" className={`${STROKE[event.direction]} forced-colors:stroke-[CanvasText]`} />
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

function Small({ first, live = false, ...props }: Props & { first: number }) {
  const clock = placed(props);
  const { ring, reach, size } = SMALL;
  // Numbers sit on a circle of their own, a thirteenth of a turn apart at least.
  const seats = spread(clock.arcs.map((arc) => arc.middle), 1 / 13, 0, 12 / 13);
  return (
    <div role="img" aria-label={summary(clock.face, props.events)} className="relative mx-auto mb-2 aspect-square max-w-full" style={{ width: `${size}rem` }}>
      <svg aria-hidden viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`} className="absolute inset-0 size-full">
        <Face {...clock} ring={ring} live={live} />
        {clock.arcs.map(({ event, middle }, index) => (
          <Arrow key={event.id} direction={event.direction} points={[spot(middle, ring + 0.6), spot(seats[index], reach - 0.75)]} />
        ))}
      </svg>
      {clock.arcs.map(({ event }, index) => {
        const at = spot(seats[index], reach);
        return (
          <span
            key={event.id}
            aria-hidden
            className={`absolute grid size-5 -translate-1/2 place-content-center rounded-full text-xs font-semibold text-ground tabular-nums ${DOT[event.direction]}`}
            style={{ left: `${50 + (at.x / size) * 100}%`, top: `${50 + (at.y / size) * 100}%` }}
          >
            {first + index}
          </span>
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
              <span className="line-clamp-2 leading-snug font-medium [overflow-wrap:anywhere]">{event.title}</span>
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
