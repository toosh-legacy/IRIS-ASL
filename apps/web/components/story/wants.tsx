import { CheckCircle, Circle } from "@phosphor-icons/react";
import { formatDate } from "@/components/evidence/format";
import type { Visit, WantRow } from "./visits";
import { LINE } from "./trend";

/** What the person said they want, from the day they said it to the day it came true. */
export function Wants({ rows, visits, picked, onPick }: { rows: WantRow[]; visits: Visit[]; picked: string | null; onPick: (id: string) => void }) {
  if (!rows.length)
    return (
      <p role="region" aria-label="Story graph" className="rounded-panel border border-paper-line bg-white p-6 text-ink-2">
        No wants marked in this period. Open any line in another view and choose “Mark as something they want”.
      </p>
    );
  const at = (session: string) => ((visits.findIndex((visit) => visit.session === session) + 0.5) / visits.length) * 100;
  const met = rows.filter((row) => row.met);
  return (
    <div>
      <p className="mb-2 text-[0.9375rem]">
        <span className="font-medium">{met.length} of {rows.length}</span> came true. {rows.length - met.length ? `${rows.length - met.length} still open.` : "None are open."}
      </p>
      <div role="region" aria-label="Story graph" tabIndex={0} className="overflow-x-auto rounded-panel border border-paper-line bg-white">
        <ul aria-label="Wants" className="min-w-[40rem] divide-y divide-paper-line">
          {rows.map(({ want, said, met: later }) => {
            // Left clamped to leave room for both dots; two dots close in time would otherwise
            // overlap and neither could be tapped.
            const from = Math.min(at(said.session_id), 93);
            const to = later ? Math.min(Math.max(at(later.session_id), from + 7), 100) : 100;
            return (
              <li key={want.utterance_id} className="grid grid-cols-[17rem_minmax(0,1fr)] items-center gap-4 py-2 pr-6 pl-4">
                <div>
                  <button type="button" aria-pressed={picked === want.utterance_id} onClick={() => onPick(want.utterance_id)} className="min-h-7 text-left leading-snug font-medium underline-offset-4 hover:underline aria-pressed:underline">
                    {want.title}
                  </button>
                  <p className="flex items-center gap-1.5 text-[0.8125rem] text-ink-2">
                    {later ? <CheckCircle aria-hidden size={16} weight="fill" className="shrink-0 text-mint-deep" /> : <Circle aria-hidden size={16} className="shrink-0" />}
                    {later ? `Came true ${formatDate(later.occurred_at)}` : `Open since ${formatDate(said.occurred_at)}`}
                  </p>
                </div>
                <div className="relative h-9">
                  <span aria-hidden className="absolute top-1/2 h-px w-full bg-paper-line" />
                  <span
                    aria-hidden
                    className={`absolute top-1/2 h-0 -translate-y-1/2 border-t-2 ${later ? "" : "border-dashed"}`}
                    style={{ left: `${from}%`, width: `${Math.max(to - from, 0)}%`, borderColor: later ? LINE.pleasant : "#6b838f" }}
                  />
                  <Point left={from} title={`Said on ${formatDate(said.occurred_at)}: ${said.text}`} on={picked === said.utterance_id} onPick={() => onPick(said.utterance_id)} />
                  {later ? <Point filled left={to} title={`Came true on ${formatDate(later.occurred_at)}: ${later.text}`} on={picked === later.utterance_id} onPick={() => onPick(later.utterance_id)} /> : null}
                </div>
              </li>
            );
          })}
        </ul>
        <div aria-hidden className="ml-[19rem] flex min-w-[20rem] justify-between border-t border-paper-line py-2 pr-6 text-[0.8125rem] text-ink-2">
          <span>{formatDate(visits[0].date)}</span>
          <span>{formatDate(visits[visits.length - 1].date)}</span>
        </div>
      </div>
    </div>
  );
}

function Point({ left, title, filled = false, on, onPick }: { left: number; title: string; filled?: boolean; on: boolean; onPick: () => void }) {
  return (
    <button type="button" title={title} aria-pressed={on} onClick={onPick} className="absolute top-1/2 flex size-7 -translate-1/2 items-center justify-center rounded-full hover:bg-paper-2 aria-pressed:bg-paper-2" style={{ left: `${left}%` }}>
      <span aria-hidden className={`size-3.5 rounded-full border-2 ${filled ? "" : "bg-white"}`} style={{ borderColor: LINE.pleasant, background: filled ? LINE.pleasant : undefined }} />
      <span className="sr-only">{title}</span>
    </button>
  );
}
