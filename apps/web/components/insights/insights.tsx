"use client";

import { CaretRightIcon, XIcon } from "@phosphor-icons/react";
import { type ReactNode, useId, useState } from "react";
import { formatClock, formatDate } from "@/components/evidence/format";
import { ChipLabel, chipClass } from "@/components/story/chip";
import { visitsOf } from "@/components/story/visits";
import type { Evidence, Meeting, Reading, Retrieval, SessionState, Story, StoryPoint, Transcript, UtteranceContext } from "@/lib/types";
import { type Felt, FeelingLine, VisitBars } from "./feeling-line";
import { currentTopic, isComplete } from "./insight-model";
import { useApi } from "./use-api";

interface Props {
  session: SessionState;
  transcripts: Transcript[];
  contexts: Record<string, { status: string; context: UtteranceContext | null }>;
  retrieval: Retrieval | null;
}

/**
 * For the therapist only, read by glancing. The first bar is this call, as it happens. Pressing the
 * feeling opens a second bar with the visits before. Nothing here is a live region, takes focus or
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
  const echo = before
    ? { when: before.occurred_at, text: before.text }
    : related
      ? { when: related.occurred_at, text: related.quote }
      : null;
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
              Past
              <CaretRightIcon aria-hidden size={14} weight="bold" />
            </span>
          </span>
          <span className="mt-1 block text-3xl leading-tight font-semibold [overflow-wrap:anywhere]">{now?.point.value ?? "Listening"}</span>
          {now ? <span className="mt-1.5 block leading-snug text-mist [overflow-wrap:anywhere]">“{now.text}”</span> : null}
        </button>
        <Section title="This call">
          <FeelingLine felt={felt} />
        </Section>
        <Section title="Talking about">
          <p className="text-lg font-medium">{topic ?? <span className="text-base font-normal text-mist">Nothing yet</span>}</p>
        </Section>
        {echo ? (
          <Section title={`Said before, ${formatDate(echo.when)}`}>
            <p className="leading-snug [overflow-wrap:anywhere]">“{echo.text}”</p>
          </Section>
        ) : null}
        {felt.length ? (
          <Section title="Feelings so far">
            <ol className="space-y-1.5">
              {felt.toReversed().map(({ point, at }) => (
                <li key={point.utterance_id + point.value} className="flex items-center gap-3">
                  <span className="w-10 shrink-0 text-sm text-mist tabular-nums">{formatClock(at)}</span>
                  <Chip point={point} />
                </li>
              ))}
            </ol>
          </Section>
        ) : null}
      </Bar>
      {past ? <PastFeelings session={session} onClose={() => setPast(false)} /> : null}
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

/** The visits before this one: how they went as a graph, then each with its feelings, newest first. */
function PastFeelings({ session, onClose }: { session: SessionState; onClose: () => void }) {
  const base = `/clients/${session.client.id}`;
  const story = useApi<Story>(`${base}/story`);
  const evidence = useApi<{ evidence: Evidence[] }>(`${base}/evidence`);
  const meetings = useApi<{ meetings: Meeting[] }>(`/meetings?client_id=${encodeURIComponent(session.client.id)}`);
  const close = (
    <button type="button" aria-label="Close past feelings" onClick={onClose} className="grid size-11 place-content-center rounded-control hover:bg-panel">
      <XIcon aria-hidden size={20} />
    </button>
  );
  const problem = story.error ?? evidence.error;
  const lines = evidence.data?.evidence.filter((line) => line.session_id !== session.id) ?? [];
  const visits = story.data ? visitsOf(story.data, lines, meetings.data?.meetings ?? []) : [];
  const of = new Map(lines.map((line) => [line.utterance_id, line.session_id]));
  const feelings = (visit: string) => {
    const own = story.data?.points.filter((point) => of.get(point.utterance_id) === visit && point.origin !== "suggested") ?? [];
    return [...new Map(own.map((point) => [point.value, point])).values()].slice(0, 5);
  };
  return (
    <Bar title="Past feelings" action={close}>
      {problem ? (
        <p role="alert" className="px-5 py-4">
          The past visits did not load. {problem.message}
        </p>
      ) : !story.data || !evidence.data ? (
        <p role="status" className="px-5 py-4 text-mist">
          Loading past visits
        </p>
      ) : (
        <>
          <Section title="Visit by visit">
            <VisitBars visits={visits.slice(-12)} />
          </Section>
          <ol>
            {visits.toReversed().map((visit) => (
              <li key={visit.session} className="border-b border-line px-5 py-3.5 last:border-b-0">
                <p className="text-sm text-mist">{formatDate(visit.date)}</p>
                <p className="leading-snug font-medium [overflow-wrap:anywhere]">{visit.title}</p>
                <ul className="mt-2 flex flex-wrap gap-1.5 empty:hidden">
                  {feelings(visit.session).map((point) => (
                    <li key={point.value} className="flex min-w-0">
                      <Chip point={point} />
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </>
      )}
    </Bar>
  );
}
