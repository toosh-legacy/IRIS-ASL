"use client";

import { CaretRightIcon, CheckCircle, XIcon } from "@phosphor-icons/react";
import { type ReactNode, useId, useState } from "react";
import { formatClock, formatDate } from "@/lib/format";
import { ChipLabel, chipClass } from "@/components/story/chip";
import type { CallSoFar, Insights as History, Reading, Retrieval, SessionState, StoryPoint, Theme, Transcript, UtteranceContext, VisitSeen } from "@/lib/types";
import { type Happened, happenings } from "./event-model";
import { EventList } from "./events";
import { type Felt, FeelingLine } from "./feeling-line";
import { Agreed, GoodTimes, hasAgreed, HistoryGraphs, Words } from "./history";
import { isComplete, topics } from "./insight-model";
import { SessionClock } from "./session-clock";
import { Sides, SidesKey } from "./two-sides";
import { useApi } from "@/lib/use-api";

interface Props {
  session: SessionState;
  transcripts: Transcript[];
  contexts: Record<string, { status: string; context: UtteranceContext | null }>;
  retrieval: Retrieval | null;
}

/**
 * For the therapist only, read by glancing. The first bar is this call as it happens: the feeling
 * now, which way the call is going, what the feelings are around, and the last visit to compare.
 * Pressing the feeling opens a second bar with the history. Nothing here is a live region, takes
 * focus or scrolls by itself, so new words never pull the eyes or the keyboard away from the signer.
 */
export function Insights({ session, transcripts, contexts, retrieval }: Props) {
  const [past, setPast] = useState(false);
  const spoken = topics(transcripts, contexts);
  const topic = spoken.at(-1);
  const covered = [...new Set(spoken.map((one) => one.topic))].filter((one) => one !== topic?.topic);
  // Asked again whenever a line has finished, has been read, or has changed.
  const version = transcripts
    .filter(isComplete)
    .map((line) => `${line.utterance_id}${line.revision}${contexts[line.utterance_id]?.status ?? ""}`)
    .join();
  const reading = useApi<Reading>(`/sessions/${session.id}/reading`, version, true).data;
  const lines = new Map(transcripts.map((line) => [line.utterance_id, line]));
  // The line begins at the first words, since a room can be open long before anyone speaks.
  const said = transcripts.filter(isComplete);
  const span = said.length ? { from: Math.min(...said.map((line) => line.t_start_ms)), to: Math.max(...said.map((line) => line.t_end_ms)) } : { from: 0, to: 0 };
  const felt: Felt[] = (reading?.so_far ?? []).flatMap((point) => {
    const line = lines.get(point.utterance_id);
    return line ? [{ point, at: line.t_start_ms, text: line.text }] : [];
  });
  const call = reading?.call;
  const now = felt.at(-1);
  const before = reading?.links.findLast((link) => !lines.has(link.utterance_id));
  const related = retrieval?.results[0];
  const recall = reading?.recall;
  const earlier = before
    ? { when: before.occurred_at, text: before.text }
    : related
      ? { when: related.occurred_at, text: related.quote }
      : null;
  // The same line twice would only fill the panel.
  const echo = earlier && !recall?.lines.some((line) => line.text === earlier.text) ? earlier : null;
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
            {now?.point.origin === "suggested" ? "Feeling now, from the story" : "Feeling now"}
            <span className="flex items-center gap-1 text-mint">
              History
              <CaretRightIcon aria-hidden size={14} weight="bold" />
            </span>
          </span>
          <span className="mt-1 block text-3xl leading-tight font-semibold [overflow-wrap:anywhere]">{now?.point.value ?? "Listening"}</span>
          {now ? <span className="mt-1.5 block leading-snug text-mist [overflow-wrap:anywhere]">“{now.text}”</span> : null}
        </button>
        <Section title="This call">
          {call?.moving ? <p className="mb-2 leading-snug font-medium">{call.moving}</p> : null}
          <Pictures events={happenings(reading?.events ?? [], transcripts)} felt={felt} span={span} />
        </Section>
        <Section title="Talking about">
          <p className="text-lg leading-snug font-medium">
            {topic ? topic.topic : <span className="text-base font-normal text-mist">Nothing yet</span>}
            {topic ? <span className="ml-2 text-sm font-normal text-mist tabular-nums">since {formatClock(topic.since)}</span> : null}
          </p>
          {covered.length ? <p className="mt-0.5 leading-snug text-mist">Before that: {covered.join(", ").toLowerCase()}</p> : null}
        </Section>
        {call?.around.length ? <Around call={call} /> : null}
        {call?.last && call.pleasant + call.unpleasant ? <Compared call={call} last={call.last} /> : null}
        {recall ? <Recall theme={recall} /> : null}
        {echo ? (
          <Section title={`Said before, ${formatDate(echo.when)}`}>
            <p className="leading-snug [overflow-wrap:anywhere]">“{echo.text}”</p>
          </Section>
        ) : null}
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

const PICTURES = ["Events", "Clock", "Line"] as const;
/** Named events are quickest to read. The clock shows where in the call they were, the line which way it goes. */
const LATEST = 4;

function Pictures({ events, felt, span }: { events: Happened[]; felt: Felt[]; span: { from: number; to: number } }) {
  const [view, setView] = useState<(typeof PICTURES)[number]>("Events");
  const name = useId();
  const older = events.length - LATEST;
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
      {view === "Line" ? (
        <>
          <FeelingLine felt={felt.filter(({ point }) => point.origin !== "suggested")} span={span} />
          <ul aria-label="Feelings so far, the latest first" className="mt-2 flex flex-wrap gap-1.5 empty:hidden">
            {[...new Map(felt.toReversed().map(({ point }) => [point.value, point])).values()].slice(0, 4).map((point) => (
              <li key={point.value} className="flex min-w-0">
                <Chip point={point} />
              </li>
            ))}
          </ul>
        </>
      ) : view === "Clock" ? (
        <SessionClock events={events} span={span} live />
      ) : events.length ? (
        <>
          <EventList events={events.slice(-LATEST)} />
          {older > 0 ? <p className="mt-2 text-sm text-soft">{older} earlier, on the clock</p> : null}
        </>
      ) : (
        <p className="text-mist">Events appear here with the feeling that was said about them.</p>
      )}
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

const Chip = ({ point }: { point: StoryPoint }) => (
  <span className={`flex min-w-0 items-center gap-1 rounded-control border px-2 py-0.5 text-[0.9375rem] font-medium text-ink ${chipClass(point)}`}>
    <ChipLabel point={point} />
  </span>
);

/** What the feelings of this call are around, counted as they come. */
function Around({ call }: { call: CallSoFar }) {
  const most = Math.max(...call.around.flatMap((one) => [one.unpleasant, one.pleasant]));
  return (
    <Section title="What the feelings are around">
      <SidesKey />
      <ul className="mt-1.5 space-y-1.5">
        {call.around.map((one) => (
          <li key={one.label}>
            <span className="sr-only">
              {one.label}: {one.unpleasant} unpleasant, {one.pleasant} pleasant
            </span>
            <Sides {...one} most={most} />
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** This call beside the visit before it, and which of its feelings are old or new. */
function Compared({ call, last }: { call: CallSoFar; last: VisitSeen }) {
  const rows = [
    { label: "This call", unpleasant: call.unpleasant, pleasant: call.pleasant },
    { label: "Last visit", unpleasant: last.unpleasant, pleasant: last.pleasant },
  ];
  const most = Math.max(...rows.flatMap((row) => [row.unpleasant, row.pleasant]));
  const back = call.kinds.filter((kind) => kind.direction < 0 && kind.visits_before > 1).toSorted((a, b) => b.visits_before - a.visits_before)[0];
  const fresh = call.kinds.filter((kind) => !kind.visits_before);
  return (
    <Section title={`Beside the last visit, ${formatDate(last.date)}`}>
      <SidesKey />
      <ul className="mt-1.5 space-y-1.5">
        {rows.map((row) => (
          <li key={row.label}>
            <span className="sr-only">
              {row.label}: {row.unpleasant} unpleasant, {row.pleasant} pleasant
            </span>
            <Sides {...row} most={most} />
          </li>
        ))}
      </ul>
      {back ? (
        <p className="mt-3 leading-snug">
          <span className="font-medium">{back.value}</span> is back. Feelings like it came up in {back.visits_before} earlier visits.
        </p>
      ) : null}
      {fresh.length ? (
        <p className="mt-2 leading-snug">
          New, not in an earlier visit: <span className="font-medium">{fresh.map((kind) => kind.value).join(", ")}</span>
        </p>
      ) : null}
    </Section>
  );
}

/** The matter being talked about now, in the visits before: how often, and one line from each side. */
function Recall({ theme }: { theme: Theme }) {
  const visits = (count: number) => `${count} ${count === 1 ? "visit" : "visits"}`;
  const lines = [-1, 1].flatMap((side) => theme.lines.find((line) => line.direction === side) ?? []);
  return (
    <Section title={`${theme.label}, in earlier visits`}>
      <p className="leading-snug">
        Unpleasant feelings in {visits(theme.unpleasant)}, pleasant in {visits(theme.pleasant)}.
      </p>
      <ul className="mt-2 space-y-2">
        {lines.map((line) => (
          <li key={line.utterance_id} className={`border-l-2 pl-3 leading-snug [overflow-wrap:anywhere] ${line.direction < 0 ? "border-unpleasant" : "border-pleasant"}`}>
            <Words line={line} />
            <span className="block text-sm text-mist">
              {line.feeling}, {formatDate(line.occurred_at)}
            </span>
          </li>
        ))}
      </ul>
    </Section>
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
