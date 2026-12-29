"use client";

import { CaretRightIcon, CheckCircle, XIcon } from "@phosphor-icons/react";
import { type ReactNode, useId, useState } from "react";
import { formatDate } from "@/lib/format";
import type { Before, Insights as History, Reading, SessionState, Transcript, UtteranceContext } from "@/lib/types";
import { DOT } from "./clock-parts";
import { type Happened, happenings, isComplete } from "./event-model";
import { type Felt, FeelingLine } from "./feeling-line";
import { Agreed, GoodTimes, hasAgreed, HistoryGraphs } from "./history";
import { SessionClock } from "./session-clock";
import { useApi } from "@/lib/use-api";

interface Props {
  session: SessionState;
  transcripts: Transcript[];
  contexts: Record<string, { status: string; context: UtteranceContext | null }>;
}

/**
 * For the therapist only, read by glancing. The first bar is this call as it happens: the feeling
 * now, the call as a clock, and what the person still wants. Pressing a part of the clock shows what
 * was said there and when it came up before. Pressing the feeling opens a second bar with the
 * history. Nothing here is a live region, takes focus or scrolls by itself, so new words never pull
 * the eyes or the keyboard away from the signer.
 */
export function Insights({ session, transcripts, contexts }: Props) {
  const [past, setPast] = useState(false);
  // Asked again whenever a line has finished, has been read, or has changed.
  const said = transcripts.filter(isComplete);
  const version = said.map((line) => `${line.utterance_id}${line.revision}${contexts[line.utterance_id]?.status ?? ""}`).join();
  const reading = useApi<Reading>(`/sessions/${session.id}/reading`, version, true).data;
  const lines = new Map(transcripts.map((line) => [line.utterance_id, line]));
  // The clock begins at the first words, since a room can be open long before anyone speaks.
  const span = said.length ? { from: Math.min(...said.map((line) => line.t_start_ms)), to: Math.max(...said.map((line) => line.t_end_ms)) } : { from: 0, to: 0 };
  const felt: Felt[] = (reading?.so_far ?? []).flatMap((point) => {
    const line = lines.get(point.utterance_id);
    return line ? [{ point, at: line.t_start_ms, text: line.text }] : [];
  });
  const now = felt.at(-1);
  const guess = now?.point.origin === "suggested";
  return (
    <>
      <Bar title="Insights" hidden={past}>
        <button
          type="button"
          aria-expanded={past}
          onClick={() => setPast(!past)}
          className="group block w-full border-b border-line px-5 py-4 text-left transition-colors duration-150 hover:bg-panel aria-expanded:bg-panel"
        >
          <span className="flex items-center justify-between text-sm text-mist">
            {guess ? "Feeling now, from the story" : "Feeling now"}
            <span className="flex items-center gap-1 text-mint">
              History
              <CaretRightIcon aria-hidden size={14} weight="bold" />
            </span>
          </span>
          <span className="mt-1 block text-3xl leading-tight font-semibold [overflow-wrap:anywhere]">{now?.point.value ?? "Listening"}</span>
          {/* A feeling that was said has its words under the clock. */}
          {guess ? <span className="mt-1.5 block leading-snug text-mist [overflow-wrap:anywhere]">“{now.text}”</span> : null}
        </button>
        <Section title="This call">
          <Pictures events={happenings(reading?.events ?? [], transcripts)} felt={felt} span={span} moving={reading?.moving ?? ""} before={reading?.before ?? {}} />
        </Section>
        {reading?.wants.length ? (
          <Section title="Still wants">
            <ul className="space-y-1.5">
              {reading.wants.slice(-3).map((want) => (
                <li key={want.utterance_id} className="leading-snug [overflow-wrap:anywhere]">
                  {want.title}
                  {reading.raised[want.utterance_id] ? (
                    <span className="flex items-center gap-1.5 text-sm text-mint">
                      <CheckCircle aria-hidden size={16} weight="fill" className="shrink-0" />
                      {reading.raised[want.utterance_id]} came up in this call
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
      </Bar>
      {past ? <HistoryBar session={session} onClose={() => setPast(false)} /> : null}
    </>
  );
}

const PICTURES = ["Clock", "Line"] as const;

/** The clock shows what was talked about and where in the call. The line shows which way the call is going. */
function Pictures({ events, felt, span, moving, before }: { events: Happened[]; felt: Felt[]; span: { from: number; to: number }; moving: string; before: Record<string, Before[]> }) {
  const [view, setView] = useState<(typeof PICTURES)[number]>("Clock");
  const name = useId();
  return (
    <>
      <fieldset className="mb-3">
        <legend className="sr-only">Picture of this call</legend>
        <div className="flex flex-wrap gap-1 rounded-control bg-tray p-1">
          {PICTURES.map((option) => (
            <label key={option} className={`relative flex min-h-9 flex-1 items-center justify-center rounded-md px-1 text-[0.9375rem] transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-pleasant ${option === view ? "bg-raised font-medium" : "text-soft"}`}>
              <input type="radio" name={name} checked={option === view} onChange={() => setView(option)} className="absolute inset-0 size-full cursor-pointer opacity-0" />
              <span className="pointer-events-none">{option}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {view === "Clock" ? (
        <SessionClock events={events} span={span} live more={(event) => <CameUpBefore links={before[event.id] ?? []} />} />
      ) : (
        <>
          {moving ? <p className="mb-2 leading-snug font-medium">{moving}</p> : null}
          <FeelingLine felt={felt.filter(({ point }) => point.origin !== "suggested")} span={span} />
        </>
      )}
    </>
  );
}

/** The same person, place or matter in earlier visits. */
function CameUpBefore({ links }: { links: Before[] }) {
  if (!links.length) return null;
  return (
    <>
      <h4 className="mt-3 text-sm text-soft">Came up before</h4>
      <ul aria-label="Came up before" className="mt-1 space-y-2">
        {links.map((link) => (
          <li key={link.date} className="grid grid-cols-[0.625rem_minmax(0,1fr)] gap-x-2 leading-snug">
            <span aria-hidden className={`mt-1.5 size-2.5 rounded-full ${DOT[link.direction]}`} />
            <span className="[overflow-wrap:anywhere]">
              {link.title}
              <span className="block text-sm text-soft">
                {link.feeling}, {formatDate(link.date)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Beside the picture on a wide screen, under it on a phone. `hidden` gives its place to the second bar until both fit. */
function Bar({ title, hidden = false, action, children }: { title: string; hidden?: boolean; action?: ReactNode; children: ReactNode }) {
  return (
    <aside
      aria-label={title}
      className={`flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-line bg-panel-2 max-lg:border-t lg:w-[21rem] lg:flex-none lg:border-l short:w-[45%] short:flex-none short:border-t-0 short:border-l tiny:h-72 tiny:flex-none ${hidden ? "max-[90rem]:hidden" : ""}`}
    >
      <div className="flex min-h-11 shrink-0 items-center justify-between border-b border-line pr-1 pl-5">
        <h2 className="font-semibold">{title}</h2>
        {action}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" tabIndex={0} role="group" aria-label={`${title} details`}>
        {children}
      </div>
    </aside>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="border-b border-line px-5 py-3.5 last:border-b-0">
      <h3 id={id} className="mb-1.5 text-sm text-mist">
        {title}
      </h3>
      {children}
    </section>
  );
}

/** What the visits before this one say, a question at a time. */
function HistoryBar({ session, onClose }: { session: SessionState; onClose: () => void }) {
  const { data, error } = useApi<History>(`/clients/${session.client.id}/insights?without=${encodeURIComponent(session.id)}`);
  const close = (
    <button type="button" aria-label="Close history" onClick={onClose} className="grid size-11 place-content-center rounded-control hover:bg-panel">
      <XIcon aria-hidden size={20} />
    </button>
  );
  return (
    <Bar title="History" action={close}>
      {error ? (
        <p role="alert" className="px-5 py-4">
          The history did not load. {error.message}
        </p>
      ) : !data ? (
        <p role="status" className="px-5 py-4 text-mist">
          Loading the history
        </p>
      ) : !data.visits.length ? (
        <p className="px-5 py-4 text-mist">This is the first visit. The history fills in from the next one on.</p>
      ) : (
        <>
          <div className="border-b border-line px-5 py-4">
            <HistoryGraphs data={data} />
          </div>
          {hasAgreed(data) ? (
            <Section title="Agreed last time">
              <Agreed data={data} />
            </Section>
          ) : null}
          {data.good_times.length ? (
            <Section title="When it felt good">
              <GoodTimes data={data} />
            </Section>
          ) : null}
        </>
      )}
    </Bar>
  );
}
