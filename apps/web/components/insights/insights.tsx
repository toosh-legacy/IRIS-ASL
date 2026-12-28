"use client";

import { CaretRightIcon, XIcon } from "@phosphor-icons/react";
import { type ReactNode, useId, useState } from "react";
import { formatDate } from "@/components/evidence/format";
import { ChipLabel, chipClass } from "@/components/story/chip";
import type { Insights as History, Reading, Retrieval, SessionState, StoryPoint, Theme, Transcript, UtteranceContext } from "@/lib/types";
import { type Felt, FeelingLine } from "./feeling-line";
import { Agreed, GoodTimes, hasAgreed, HistoryGraphs, Words } from "./history";
import { currentTopic, isComplete } from "./insight-model";
import { useApi } from "./use-api";

interface Props {
  session: SessionState;
  transcripts: Transcript[];
  contexts: Record<string, { status: string; context: UtteranceContext | null }>;
  retrieval: Retrieval | null;
}

/**
 * For the therapist only, read by glancing. The first bar is this call, as it happens, with what
 * earlier visits hold on the same matter. Pressing the feeling opens a second bar with the history. Nothing here is a live region, takes focus or
 * scrolls by itself, so new words never pull the eyes or the keyboard away from the signer.
 */
export function Insights({ session, transcripts, contexts, retrieval }: Props) {
  const [past, setPast] = useState(false);
  const topic = currentTopic(transcripts, contexts);
  // Asked again whenever a line has finished, has been read, or has changed.
  const version = transcripts
    .filter(isComplete)
    .map((line) => `${line.utterance_id}${line.revision}${contexts[line.utterance_id]?.status ?? ""}`)
    .join();
  const reading = useApi<Reading>(`/sessions/${session.id}/reading`, version, true).data;
  const lines = new Map(transcripts.map((line) => [line.utterance_id, line]));
  const felt: Felt[] = (reading?.so_far ?? []).flatMap((point) => {
    const line = lines.get(point.utterance_id);
    return line ? [{ point, at: line.t_start_ms, text: line.text }] : [];
  });
  const now = felt.at(-1);
  const before = reading?.links.at(-1);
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
          <FeelingLine felt={felt} />
          <ul aria-label="Feelings so far, the latest first" className="mt-2 flex flex-wrap gap-1.5 empty:hidden">
            {[...new Map(felt.toReversed().map(({ point }) => [point.value, point])).values()].slice(0, 4).map((point) => (
              <li key={point.value} className="flex min-w-0">
                <Chip point={point} />
              </li>
            ))}
          </ul>
        </Section>
        <Section title="Talking about">
          <p className="text-lg font-medium">{topic ?? <span className="text-base font-normal text-mist">Nothing yet</span>}</p>
        </Section>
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
