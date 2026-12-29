import Link from "next/link";
import { useId, useState } from "react";
import { formatDate } from "@/lib/format";
import type { Clock, Theme } from "@/lib/types";
import { faceFor, turnsOf } from "./event-model";
import { arc, DOT, EventKey, spot, STROKE } from "./clock-parts";
import { firstTheme } from "./glance";

const CELL = { width: 8.5, height: 6.5, ring: 2.35 };

/**
 * The visits that share one person, place or matter, each as a small clock, with a thread running
 * from the part of one visit where it came up to the same matter in the next. The thread is an
 * order in time, never a cause.
 */
export function LinkedVisits({ themes, clocks, linked }: { themes: Theme[]; clocks: Clock[]; linked: boolean }) {
  const [picked, setPicked] = useState(firstTheme(themes)?.key);
  const name = useId();
  if (!themes.length) return null;
  const now = themes.find((theme) => theme.key === picked) ?? themes[0];
  const all = clocks.filter((clock) => clock.events.some((event) => event.themes.includes(now.key)));
  const shown = all.slice(linked ? -8 : -4);
  const own = shown.flatMap((clock) => clock.events.filter((event) => event.themes.includes(now.key)));
  return (
    <>
      <fieldset>
        <legend className="mb-2 text-sm text-soft">What links the visits</legend>
        <div className="flex flex-wrap gap-1.5">
          {themes.map((theme) => (
            <label
              key={theme.key}
              className={`relative flex min-h-9 items-center gap-1.5 rounded-control border px-3 text-[0.9375rem] transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-pleasant ${theme === now ? "border-pleasant bg-picked font-medium" : "border-line-strong hover:bg-picked"}`}
            >
              <input type="radio" name={name} checked={theme === now} onChange={() => setPicked(theme.key)} className="absolute inset-0 size-full cursor-pointer opacity-0" />
              {theme.label}
              <span className="text-sm font-normal text-soft tabular-nums">
                {theme.visits}
                <span className="sr-only"> visits</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <ol aria-label={`Visits linked by ${now.label.toLowerCase()}`} className="mt-5 flex flex-wrap gap-y-6">
        {shown.map((clock, index) => (
          <Visit key={clock.session_id} clock={clock} theme={now.key} first={index === 0} last={index === shown.length - 1} linked={linked} />
        ))}
      </ol>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <EventKey events={own} />
        <p className="text-sm text-soft">{all.length > shown.length ? `The latest ${shown.length} of ${all.length} visits, oldest first` : "Oldest visit first"}</p>
      </div>
    </>
  );
}

function Visit({ clock, theme, first, last, linked }: { clock: Clock; theme: string; first: boolean; last: boolean; linked: boolean }) {
  const { width, height, ring } = CELL;
  const span = { from: clock.from_ms, to: clock.to_ms };
  const face = faceFor(span.to - span.from);
  const arcs = clock.events.map((event) => ({ event, on: event.themes.includes(theme), ...turnsOf({ from: event.from_ms, to: event.to_ms }, span, face, 0.05) }));
  const own = arcs.filter(({ on }) => on);
  const knots = own.map(({ middle }) => spot(middle, ring));
  const [start, end] = [knots[0], knots[knots.length - 1]];
  const main = own[own.length - 1].event;
  // Level at the edges, so that it meets the thread of the next visit without a corner.
  const thread = [
    first ? `M${start.x} ${start.y}` : `M${-width / 2} 0C${-width / 2 + 1.6} 0 ${start.x - 1.4} ${start.y} ${start.x} ${start.y}`,
    ...knots.slice(1).map(({ x, y }) => `L${x} ${y}`),
    last ? "" : `C${end.x + 1.4} ${end.y} ${width / 2 - 1.6} 0 ${width / 2} 0`,
  ].join("");
  const body = (
    <>
      <svg aria-hidden viewBox={`${-width / 2} ${-height / 2} ${width} ${height}`} className="block w-full">
        <circle r={ring} fill="none" strokeWidth="0.75" className="stroke-tray" />
        {arcs.map(({ event, on, from, to }) =>
          on ? null : <path key={event.utterance_id} d={arc(from, to, ring)} fill="none" strokeWidth="0.75" className={`${STROKE[event.direction]} opacity-30`} />,
        )}
        <path d={thread} fill="none" strokeWidth="0.13" strokeLinecap="round" className="stroke-soft forced-colors:stroke-[CanvasText]" />
        {own.map(({ event, from, to }) => (
          <path key={event.utterance_id} d={arc(from, to, ring)} fill="none" strokeWidth="1.15" className={`${STROKE[event.direction]} forced-colors:stroke-[CanvasText]`} />
        ))}
      </svg>
      <span className="block px-2 text-center">
        <span className="block text-sm text-soft">{formatDate(clock.date)}</span>
        <span className="mt-0.5 line-clamp-3 text-[0.9375rem] leading-snug font-medium [overflow-wrap:anywhere]">{main.title}</span>
        <span className="mt-0.5 flex items-center justify-center gap-1.5 text-sm text-soft">
          <span aria-hidden className={`size-2 shrink-0 rounded-full ${DOT[main.direction]}`} />
          {main.feeling}
        </span>
      </span>
    </>
  );
  return (
    <li style={{ width: `${width}rem` }} className="max-w-full">
      {linked ? (
        <Link href={`/review/${clock.session_id}`} className="block rounded-control pb-1.5 transition-colors duration-150 hover:bg-picked">
          {body}
        </Link>
      ) : (
        body
      )}
    </li>
  );
}
