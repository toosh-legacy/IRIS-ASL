"use client";

import { Flag } from "@phosphor-icons/react";
import { useLayoutEffect, useRef } from "react";
import { formatDate } from "@/components/evidence/format";
import type { LensLink, Meeting, Moment } from "@/lib/types";
import { CheckIns } from "./check-ins";
import { ChipLabel, chipClass } from "./chip";
import { CHIP, curve, type Layout, type Shape } from "./layout";
import { rem } from "./units";

const GUTTER = "w-20 sm:w-28";

/** The drawing alone: it is told what to show and reports what was pressed. */
export function Canvas({
  shape,
  layout,
  links,
  moments,
  meetings,
  picked,
  onPick,
}: {
  shape: Shape;
  layout: Layout;
  links: LensLink[];
  moments: Map<string, Moment>;
  meetings: Meeting[];
  picked: string | null;
  onPick: (id: string | null) => void;
}) {
  const { width, height, spots, columns, bands } = layout;
  // The latest meetings matter most, so the drawing opens at its end.
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = shape === "map" ? 0 : scroller.current.scrollWidth;
  }, [shape, width]);

  const at = new Map(spots.map((spot) => [spot.id, spot]));
  const drawn = links.flatMap((link) => {
    const from = at.get(link.from_utterance_id);
    const to = at.get(link.to_utterance_id);
    return from && to ? [{ link, from, to, on: picked === from.id || picked === to.id }] : [];
  });
  const joined = new Set(drawn.filter((d) => d.on).flatMap((d) => [d.from.id, d.to.id]));
  const label = (text: string, top: number, tall: number) => (
    <span key={text} className="absolute right-2 left-3 flex items-center text-xs leading-tight text-ink-2 sm:left-4 sm:text-[0.8125rem]" style={{ top: rem(top), height: rem(tall) }}>
      {text}
    </span>
  );

  return (
    <div
      ref={scroller}
      role="region"
      aria-label="Story graph"
      tabIndex={0}
      className="relative flex overflow-x-auto overscroll-x-contain rounded-panel border border-paper-line bg-white"
    >
      {/* What each row is. It stays while the story scrolls past. */}
      <div aria-hidden className={`sticky left-0 z-20 shrink-0 border-r border-paper-line bg-white ${GUTTER}`}>
        <div className={shape === "map" ? "h-10" : "h-26"} />
        {shape === "map" ? null : <div className="relative border-b border-paper-line" style={{ height: rem(92) }}>{label("Own check-in", 0, 92)}</div>}
        <div className="relative" style={{ height: rem(height) }}>
          {bands.map((band) => label(band.label, band.top, band.height))}
        </div>
      </div>

      <div className="relative shrink-0" style={{ width: rem(width) }}>
        <ol aria-label={shape === "map" ? "Fields" : "Moments"} className={`flex border-b border-paper-line ${shape === "map" ? "h-10" : "h-26"}`}>
          {columns.map((column) => (
            <li key={column.session} className="shrink-0 overflow-hidden border-l border-paper-line px-2.5 py-2 first:border-l-0" style={{ width: rem(column.width) }}>
              {shape === "map" ? (
                <span className="text-[0.9375rem] font-medium">{column.session}</span>
              ) : (
                <>
                  <span className="block text-[0.8125rem] text-ink-2">{formatDate(column.date)}</span>
                  {spots
                    .filter((spot) => spot.line.session_id === column.session && moments.has(spot.id))
                    .slice(0, 2)
                    .map((spot) => (
                      <button
                        key={spot.id}
                        type="button"
                        aria-pressed={picked === spot.id}
                        onClick={() => onPick(picked === spot.id ? null : spot.id)}
                        className="flex min-h-7 w-full items-center gap-1.5 text-left text-[0.8125rem] leading-tight font-medium underline-offset-4 hover:underline aria-pressed:underline"
                      >
                        <Flag aria-hidden size={14} weight={moments.get(spot.id)!.by === "therapist" ? "fill" : "regular"} className="shrink-0" />
                        <span className="line-clamp-2">{moments.get(spot.id)!.title}</span>
                      </button>
                    ))}
                </>
              )}
            </li>
          ))}
        </ol>
        {shape === "map" ? null : <CheckIns columns={columns} meetings={meetings} width={width} />}

        <div className="relative" style={{ height: rem(height) }}>
          <svg aria-hidden viewBox={`0 0 ${width} ${height}`} className="absolute inset-0 size-full">
            {bands.slice(1).map((band) => (
              <line key={band.label} x1="0" x2={width} y1={band.top} y2={band.top} className="stroke-paper-line" />
            ))}
            {columns.slice(1).map((column) => (
              <line key={column.session} x1={column.left} x2={column.left} y1="0" y2={height} className="stroke-paper-line" />
            ))}
            {drawn
              .toSorted((a, b) => Number(a.on) - Number(b.on))
              .map(({ link, from, to, on }) => (
                <path
                  key={link.from_utterance_id + link.to_utterance_id}
                  d={curve(from, to)}
                  fill="none"
                  strokeWidth={on ? 2.5 : 1.25}
                  className={`transition-opacity duration-150 forced-colors:stroke-[CanvasText] ${on ? "stroke-slate" : `stroke-line-strong ${picked ? "opacity-20" : "opacity-55"}`}`}
                />
              ))}
          </svg>
          <ul aria-label="Lines in the story">
            {spots.map(({ id, line, point, x, y }) => {
              const moment = moments.get(id);
              const dim = picked && picked !== id && !joined.has(id);
              return (
                <li key={id} className="absolute -translate-1/2" style={{ left: rem(x), top: rem(y) }}>
                  <button
                    type="button"
                    aria-pressed={picked === id}
                    title={line.text}
                    onClick={() => onPick(picked === id ? null : id)}
                    style={point ? { width: rem(CHIP.width), height: rem(CHIP.height) } : undefined}
                    className={`flex items-center justify-center gap-1 text-xs font-medium transition-[opacity,background-color,border-color] duration-150 ${
                      point ? `rounded-control border px-1.5 ${chipClass(point)}` : "size-6"
                    } ${picked === id ? "ring-2 ring-slate ring-offset-2" : "hover:border-slate"} ${dim ? "opacity-60" : ""}`}
                  >
                    {moment ? <Flag aria-hidden size={12} weight="fill" className="shrink-0" /> : null}
                    {point ? <ChipLabel point={point} /> : moment ? null : <span aria-hidden className="size-2.5 rounded-full bg-line-strong" />}
                    <span className="sr-only">
                      {moment ? `, ${moment.title}` : ""}: {line.text} {formatDate(line.occurred_at)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {/* The meaning, written on the line itself. */}
          {drawn
            .filter((d) => d.on)
            .map(({ link, from, to }) => (
              <span
                key={link.from_utterance_id + link.to_utterance_id}
                aria-hidden
                className="pointer-events-none absolute z-10 w-max max-w-44 -translate-1/2 rounded-control bg-slate px-2 py-1 text-center text-xs leading-tight text-paper"
                style={{ left: rem(Math.min(Math.max((from.x + to.x) / 2, 90), width - 90)), top: rem(Math.max((from.y + to.y) / 2 - 26, 12)) }}
              >
                {link.meaning}
              </span>
            ))}
        </div>
      </div>
    </div>
  );
}
