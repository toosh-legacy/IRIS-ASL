"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { MOODS } from "@/components/portal/moods";
import { formatDate } from "@/components/evidence/format";
import { DataTable } from "./data-table";
import { rem } from "./units";
import type { Visit } from "./visits";

const MOOD = 104;
const PLOT = 170;
const NAMES = 158;
export const LINE = { pleasant: "#0b8f7c", unpleasant: "#c26a00" };
const SERIES = [
  { key: "pleasant", label: "Pleasant feelings", color: LINE.pleasant },
  { key: "unpleasant", label: "Unpleasant feelings", color: LINE.unpleasant },
] as const;

/** Every visit on one line, each named after what happened. Pressing one opens it. */
export function Trend({ visits, onOpen }: { visits: Visit[]; onOpen: (session: string) => void }) {
  const [over, setOver] = useState<number | null>(null);
  // The latest visit matters most, so the drawing opens there, not at the start of the story.
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth;
  }, [visits.length]);
  const most = Math.max(3, ...visits.flatMap((visit) => [visit.pleasant, visit.unpleasant]));
  const x = (index: number) => ((index + 0.5) / visits.length) * 100;
  const y = (count: number) => 12 + (1 - count / most) * (PLOT - 24);
  const moodY = (rating: number) => MOOD - 14 - (rating - 1) * 19;
  const ticks = [0, Math.round(most / 2), most];
  const now = over === null ? null : visits[over];
  const path = (value: (visit: Visit) => number | null) => {
    let open = false;
    return visits
      .map((visit, index) => {
        const at = value(visit);
        const command = at === null ? "" : `${open ? "L" : "M"} ${x(index)} ${at}`;
        open = at !== null;
        return command;
      })
      .join(" ");
  };
  return (
    <div>
      <ul aria-label="Lines" className="mb-2 flex flex-wrap gap-x-5 gap-y-1 text-[0.9375rem]">
        {SERIES.map(({ key, label, color }) => (
          <li key={key} className="flex items-center gap-2">
            <span aria-hidden className="h-0.5 w-5" style={{ background: color }} />
            {label} said
          </li>
        ))}
      </ul>
      <div ref={scroller} role="region" aria-label="Story graph" tabIndex={0} className="overflow-x-auto overscroll-x-contain rounded-panel border border-paper-line bg-white">
        <div className="grid grid-cols-[5.5rem_minmax(0,1fr)]" style={{ minWidth: rem(110 + visits.length * 32) }}>
          <div aria-hidden className="relative text-xs text-ink-2">
            {MOODS.filter((mood) => mood.rating % 2).map((mood) => (
              <span key={mood.rating} className="absolute right-3 -translate-y-1/2" style={{ top: rem(moodY(mood.rating)) }}>
                {mood.word}
              </span>
            ))}
            {ticks.map((tick) => (
              <span key={tick} className="absolute right-3 -translate-y-1/2 tabular-nums" style={{ top: rem(MOOD + y(tick)) }}>
                {tick}
              </span>
            ))}
          </div>
          <div className="relative border-l border-paper-line" style={{ height: rem(MOOD + PLOT + NAMES) }} onPointerLeave={() => setOver(null)}>
            {over !== null ? <span aria-hidden className="absolute top-0 w-px bg-line-strong" style={{ left: `${x(over)}%`, height: rem(MOOD + PLOT) }} /> : null}
            <svg aria-hidden viewBox={`0 0 100 ${MOOD}`} preserveAspectRatio="none" className="absolute inset-x-0 top-0 w-full" style={{ height: rem(MOOD) }}>
              <path d={path((visit) => visit.mood && moodY(visit.mood.rating))} fill="none" strokeWidth="2" vectorEffect="non-scaling-stroke" className="stroke-ink-2 forced-colors:stroke-[CanvasText]" />
            </svg>
            <span className="absolute left-2 bg-white/85 text-xs font-medium" style={{ top: rem(4) }}>
              Own check-in
            </span>
            <div className="absolute inset-x-0 border-t border-paper-line" style={{ top: rem(MOOD), height: rem(PLOT) }}>
              <svg aria-hidden viewBox={`0 0 100 ${PLOT}`} preserveAspectRatio="none" className="absolute inset-0 size-full">
                {ticks.map((tick) => (
                  <line key={tick} x1="0" x2="100" y1={y(tick)} y2={y(tick)} vectorEffect="non-scaling-stroke" className="stroke-paper-line" />
                ))}
                {SERIES.map(({ key, color }) => (
                  <path key={key} d={path((visit) => y(visit[key]))} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" className="forced-colors:stroke-[CanvasText]" />
                ))}
              </svg>
            </div>
            <ol aria-label="Visits">
              {visits.map((visit, index) => (
                <li key={visit.session} className="absolute inset-y-0" style={{ left: `${(index / visits.length) * 100}%`, width: `${100 / visits.length}%` }}>
                  {visit.mood ? <Dot top={moodY(visit.mood.rating)} color="#4a5b64" /> : null}
                  {SERIES.map(({ key, color }) => (
                    <Dot key={key} top={MOOD + y(visit[key])} color={color} />
                  ))}
                  <span aria-hidden className="absolute left-1/2 origin-top-right -translate-x-full -rotate-45 truncate pr-1 text-right text-xs text-ink-2" style={{ top: rem(MOOD + PLOT + 6), width: rem(Math.min(176, 124 + index * 40)) }}>
                    {visit.title}
                  </span>
                  <button
                    type="button"
                    onPointerEnter={() => setOver(index)}
                    onFocus={() => setOver(index)}
                    onBlur={() => setOver(null)}
                    onClick={() => onOpen(visit.session)}
                    className="absolute inset-0 w-full cursor-pointer"
                  >
                    <span className="sr-only">
                      {formatDate(visit.date)}: {visit.title}. Pleasant {visit.pleasant}, unpleasant {visit.unpleasant}
                      {visit.mood ? `, check-in ${visit.mood.word.toLowerCase()}` : ""}. Open this visit
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
      {/* Always there, so nothing below moves when the pointer does. */}
      <p aria-hidden className="mt-2 min-h-6 text-[0.9375rem]">
        {now ? (
          <>
            <span className="font-medium">{now.title}</span>{" "}
            <span className="text-ink-2">
              {formatDate(now.date)}. Pleasant {now.pleasant}, unpleasant {now.unpleasant}
              {now.mood ? `, check-in ${now.mood.word.toLowerCase()}` : ""}.
            </span>
          </>
        ) : (
          <span className="text-ink-2">Point at a visit to read it. Press it to open its lines.</span>
        )}
      </p>
      <DataTable
        head={["Visit", "Date", "Check-in", "Pleasant", "Unpleasant"]}
        rows={visits.map((visit) => [visit.title, formatDate(visit.date), visit.mood?.word ?? "None", visit.pleasant, visit.unpleasant])}
      />
    </div>
  );
}

function Dot({ top, color }: { top: number; color: string }) {
  return <span aria-hidden className="absolute left-1/2 size-2.5 -translate-1/2 rounded-full ring-2 ring-white" style={{ top: rem(top), background: color }} />;
}
