"use client";

import { Fragment, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Quote } from "@/components/evidence/evidence-detail";
import { formatDate } from "@/components/evidence/format";
import type { Evidence, Meeting } from "@/lib/types";
import { feelingRows, type Kinds } from "./model";
import { MOODS, moodOf } from "./moods";

const LANE = 168;
const SHOWN = 8;
/** The kinds of feeling that return come first, and the rest wait behind a button. */
const ROWS = 7;
/** Unpleasant, neither, pleasant. The row says it in words, so color is never the only sign. */
export const TONE: Record<number, { chip: string; line: string }> = {
  [-1]: { chip: "border-amber-deep bg-[#f3e7cf]", line: "bg-amber-deep" },
  0: { chip: "border-line-strong bg-paper-2", line: "bg-line-strong" },
  1: { chip: "border-mint-deep bg-[#d3efeb]", line: "bg-mint-deep" },
};
const lineY = (rating: number) => ((MOODS.length - rating + 0.5) / MOODS.length) * LANE;
const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/**
 * Two things on one time line: the patient's own check-in, and the feelings said, one row per kind.
 * Both come from the patient. Pressing a word opens the exact lines behind it, right under its row.
 */
export function Patterns({
  meetings,
  evidence,
  kinds,
  name,
}: {
  meetings: Meeting[];
  evidence: Evidence[];
  kinds: Kinds;
  name: string;
}) {
  // On a phone only a few meetings fit, and the latest ones matter most.
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth;
  }, []);
  const [picked, setPicked] = useState<{ value: string; meeting: string } | null>(null);
  const said = new Set(evidence.map((line) => line.session_id));
  const recorded = meetings
    .filter((m) => m.checkin !== null || (m.session_id && said.has(m.session_id)));
  const columns = recorded.slice(-SHOWN);
  const [everything, setEverything] = useState(false);
  const every = feelingRows(columns, evidence, kinds);
  const rows = everything ? every : every.slice(0, ROWS);
  if (!columns.length)
    return (
      <p className="max-w-prose text-ink-2">
        Nothing to show yet. This fills in as {name} checks in before meetings and approves lines that state a feeling.
      </p>
    );

  const at = (index: number) => ((index + 0.5) / columns.length) * 100;
  // A missing check-in is a gap, never a line drawn across it.
  const runs: string[] = [];
  let run: string[] = [];
  columns.forEach((meeting, index) => {
    if (meeting.checkin !== null) run.push(`${at(index)},${lineY(meeting.checkin)}`);
    if (meeting.checkin === null || index === columns.length - 1) {
      if (run.length > 1) runs.push(run.join(" "));
      run = [];
    }
  });
  return (
    <div>
      <div
        ref={scroller}
        role="region"
        aria-label="Check-ins and feelings by meeting"
        tabIndex={0}
        // Positioned, so the hidden text for screen readers scrolls with it instead of widening the page.
        className="relative overflow-x-auto overscroll-x-contain rounded-panel border border-paper-line bg-white py-4 pr-4 sm:py-6 sm:pr-6"
      >
        <table className="w-full table-fixed" style={{ minWidth: `${8.5 + columns.length * 5.5}rem` }}>
          <caption className="sr-only">Check-ins and stated feelings by meeting</caption>
          <colgroup>
            <col className="w-32 sm:w-34" />
          </colgroup>
          <thead>
            <tr>
              <td className="sticky left-0 z-10 bg-white" />
              {columns.map((meeting) => (
                <th key={meeting.id} scope="col" className="pb-3 text-[0.9375rem] font-medium">
                  {shortDate(meeting.starts_at)}
                  <span className="sr-only">, {meeting.title}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row" className="sticky left-0 z-10 bg-white pr-3 pl-4 sm:pl-6 text-left align-top font-normal" style={{ height: LANE }}>
                <span className="sr-only">Check-in</span>
                <span aria-hidden className="flex h-full flex-col justify-around text-[0.8125rem] text-ink-2">
                  {MOODS.toReversed().map((mood) => (
                    <span key={mood.rating}>{mood.word}</span>
                  ))}
                </span>
              </th>
              <td colSpan={columns.length} className="p-0">
                <div className="relative" style={{ height: LANE }}>
                  <svg aria-hidden viewBox={`0 0 100 ${LANE}`} preserveAspectRatio="none" className="absolute inset-0 size-full">
                    {MOODS.map(({ rating }) => (
                      <line
                        key={rating}
                        x1="0"
                        x2="100"
                        y1={lineY(rating)}
                        y2={lineY(rating)}
                        className="stroke-paper-line"
                        vectorEffect="non-scaling-stroke"
                      />
                    ))}
                    {runs.map((points) => (
                      <polyline
                        key={points}
                        points={points}
                        fill="none"
                        strokeWidth="2"
                        className="stroke-mint-deep forced-colors:stroke-[CanvasText]"
                        vectorEffect="non-scaling-stroke"
                      />
                    ))}
                  </svg>
                  <ul>
                    {columns.map((meeting, index) => {
                      const mood = moodOf(meeting.checkin);
                      return mood ? (
                        <li
                          key={meeting.id}
                          className="absolute flex size-8 -translate-1/2 items-center justify-center rounded-full bg-white text-mint-deep"
                          style={{ left: `${at(index)}%`, top: lineY(mood.rating) }}
                        >
                          <mood.Icon aria-hidden size={30} weight={mood.weight} />
                          <span className="sr-only">
                            {formatDate(meeting.starts_at)}: {mood.word}
                          </span>
                        </li>
                      ) : null;
                    })}
                  </ul>
                </div>
              </td>
            </tr>
            {rows.map((row, index) => {
              const said = row.cells.flatMap((cell, column) => (cell.length ? [column] : []));
              const open = row.cells
                .flatMap((cell, column) => cell.map((word) => ({ ...word, meeting: columns[column] })))
                .find((word) => word.value === picked?.value && word.meeting.id === picked.meeting);
              const tone = TONE[row.direction];
              return (
                <Fragment key={row.label}>
                  <tr className={index ? "" : "border-t-8 border-white forced-colors:border-t-0"}>
                    <th scope="row" className="sticky left-0 z-10 border-t border-paper-line bg-white py-1 pr-3 pl-4 text-left text-[0.9375rem] leading-tight font-medium sm:pl-6">
                      {row.label}
                    </th>
                    {row.cells.map((cell, column) => {
                      const meeting = columns[column];
                      return (
                        <td key={meeting.id} className="relative border-t border-paper-line px-0.5 py-1 text-center">
                          {/* The thread: it runs from the first meeting that names this kind to the last. */}
                          {column >= said[0] && column <= said.at(-1)! && said.length > 1 ? (
                            <span
                              aria-hidden
                              className={`absolute top-1/2 h-0.5 -translate-y-1/2 ${tone.line} ${column === said[0] ? "left-1/2" : "left-0"} ${column === said.at(-1) ? "right-1/2" : "right-0"}`}
                            />
                          ) : null}
                          {cell.map(({ value, lines }) => {
                            const on = picked?.value === value && picked.meeting === meeting.id;
                            return (
                              <button
                                key={value}
                                type="button"
                                aria-expanded={on}
                                onClick={() => setPicked(on ? null : { value, meeting: meeting.id })}
                                className="group relative flex min-h-11 w-full items-center justify-center"
                              >
                                <span
                                  aria-hidden
                                  title={value}
                                  className={`max-w-full truncate rounded-control border px-1.5 py-1 text-xs leading-tight font-medium transition-colors duration-150 ${on ? "border-slate bg-slate text-paper" : `${tone.chip} group-hover:border-slate`}`}
                                >
                                  {value}
                                  {lines.length > 1 ? ` ×${lines.length}` : ""}
                                </span>
                                <span className="sr-only">
                                  {value}, said in {lines.length} {lines.length === 1 ? "line" : "lines"} on {formatDate(meeting.starts_at)}
                                </span>
                              </button>
                            );
                          })}
                          {cell.length ? null : <span className="block h-11" />}
                        </td>
                      );
                    })}
                  </tr>
                  {open ? (
                    <tr>
                      <td colSpan={columns.length + 1} className="p-0">
                        <ul className="sticky left-0 max-w-[min(100%,calc(100vw-2.5rem))] space-y-3 bg-paper-2 px-4 py-4 sm:px-6">
                          {open.lines.map((line) => (
                            <li key={line.utterance_id} className="max-w-prose">
                              <p className="text-lg leading-7 [overflow-wrap:anywhere]">
                                <Quote text={line.text} spans={line.items.filter((i) => i.value === open.value).map((i) => i.source_span)} />
                              </p>
                              <p className="text-[0.9375rem] text-ink-2">
                                {line.session_label}, {formatDate(line.occurred_at)}
                                {line.topic ? `, ${line.topic.toLowerCase()}` : ""}
                              </p>
                            </li>
                          ))}
                        </ul>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {every.length > ROWS ? (
        <Button
          className="mt-3"
          aria-expanded={everything}
          onClick={() => {
            setPicked(null);
            setEverything(!everything);
          }}
        >
          {everything ? "Show fewer" : `Show all ${every.length} kinds of feeling`}
        </Button>
      ) : null}
      <p className="mt-3 max-w-prose text-[0.9375rem] text-ink-2">
        {recorded.length > SHOWN ? `The last ${SHOWN} of ${recorded.length} meetings. ` : null}
        Faces are {name}&apos;s own check-ins. Below them are the feelings {name} said, in the same words; press one to read
        the line. A thread joins feelings of the same kind. None of this is a diagnosis or a score.
      </p>
    </div>
  );
}
