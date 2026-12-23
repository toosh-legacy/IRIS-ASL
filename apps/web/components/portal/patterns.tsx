"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Quote } from "@/components/evidence/evidence-detail";
import { formatDate } from "@/components/evidence/format";
import type { Evidence, Meeting } from "@/lib/types";
import { feelingRows } from "./model";
import { MOODS, moodOf } from "./moods";

const LANE = 168;
const SHOWN = 8;
/** Most feelings are said once. The ones that return come first, and the rest wait behind a button. */
const ROWS = 7;
const lineY = (rating: number) => ((MOODS.length - rating + 0.5) / MOODS.length) * LANE;
const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/**
 * Two things on one time line: the patient's own check-in, and how often each feeling was said.
 * Both come from the patient. Pressing a dot opens the exact words behind it.
 */
export function Patterns({ meetings, evidence, name }: { meetings: Meeting[]; evidence: Evidence[]; name: string }) {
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
  const every = feelingRows(columns, evidence);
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
  const open = picked && rows.find((row) => row.value === picked.value);
  const lines = open ? (open.cells[columns.findIndex((m) => m.id === picked.meeting)] ?? []) : [];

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
        <table className="w-full table-fixed" style={{ minWidth: `${8 + columns.length * 4.5}rem` }}>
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
            {rows.map((row, index) => (
              <tr key={row.value} className={index ? "" : "border-t-8 border-white forced-colors:border-t-0"}>
                <th scope="row" className="sticky left-0 z-10 border-t border-paper-line bg-white pr-3 pl-4 sm:pl-6 text-left text-[0.9375rem] font-medium">
                  {row.value}
                </th>
                {row.cells.map((cell, column) => {
                  const meeting = columns[column];
                  const on = picked?.value === row.value && picked.meeting === meeting.id;
                  const size = Math.min(22 + (cell.length - 1) * 8, 40);
                  return (
                    <td key={meeting.id} className="border-t border-paper-line p-0 text-center">
                      {cell.length ? (
                        <button
                          type="button"
                          aria-pressed={on}
                          onClick={() => setPicked(on ? null : { value: row.value, meeting: meeting.id })}
                          className="inline-flex size-12 items-center justify-center"
                        >
                          <span
                            aria-hidden
                            className={`inline-flex items-center justify-center rounded-full text-[0.8125rem] font-semibold text-white transition-colors duration-150 ${on ? "bg-slate" : "bg-mint-deep"}`}
                            style={{ width: size, height: size }}
                          >
                            {cell.length}
                          </span>
                          <span className="sr-only">
                            {row.value}, said in {cell.length} {cell.length === 1 ? "line" : "lines"} on{" "}
                            {formatDate(meeting.starts_at)}
                          </span>
                        </button>
                      ) : (
                        <span className="block h-12" />
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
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
          {everything ? "Show the most said" : `Show all ${every.length} feelings`}
        </Button>
      ) : null}
      <div aria-live="polite" className="mt-3 max-w-prose">
        {lines.length ? (
          <ul className="space-y-3">
            {lines.map((line) => (
              <li key={line.utterance_id}>
                <p className="text-lg leading-7">
                  <Quote text={line.text} spans={line.items.filter((i) => i.value === picked?.value).map((i) => i.source_span)} />
                </p>
                <p className="text-[0.9375rem] text-ink-2">
                  {line.session_label}, {formatDate(line.occurred_at)}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[0.9375rem] text-ink-2">
            {recorded.length > SHOWN ? `The last ${SHOWN} of ${recorded.length} meetings. ` : null}
            Faces are {name}&apos;s own check-ins. Dots count approved lines that state the feeling; press one to read the
            words. Neither is a diagnosis or a score.
          </p>
        )}
      </div>
    </div>
  );
}
