"use client";

import { ArrowLeft } from "@phosphor-icons/react";
import Link from "next/link";
import { LoadError, PageShell, Skeleton } from "@/components/insights/page-shell";
import { SessionNotes } from "@/components/insights/session-notes";
import { useApi } from "@/components/insights/use-api";
import { buttonClass } from "@/components/ui/button";
import { type Felt, FeelingLine } from "@/components/insights/feeling-line";
import { ChipLabel, chipClass } from "@/components/story/chip";
import type { SessionState, Story, Transcript } from "@/lib/types";
import { TherapistOnly } from "@/components/portal/therapist-only";
import { formatClock, formatDate } from "./format";
import { SummaryEditor } from "./summary-editor";

const card = "rounded-panel border border-paper-line bg-white p-5 sm:p-6";

export function ReviewView({ sessionId }: { sessionId: string }) {
  return (
    <PageShell title="Session review">
      {({ user }) => (user.role === "therapist" ? <ReviewBody sessionId={sessionId} /> : <TherapistOnly />)}
    </PageShell>
  );
}

function ReviewBody({ sessionId }: { sessionId: string }) {
  const session = useApi<SessionState>(`/sessions/${sessionId}`);
  const transcript = useApi<{ transcripts: Transcript[] }>(`/sessions/${sessionId}/transcript`);

  if (!session.data) {
    return (
      <div className="space-y-6">
        <h1 className="text-3xl font-semibold">Session review</h1>
        {session.error ? (
          <LoadError error={session.error} what="This session" onRetry={session.reload} />
        ) : (
          <Skeleton label="Loading the session" />
        )}
      </div>
    );
  }

  const state = session.data;
  const ended = state.state === "ended";
  const lines = (transcript.data?.transcripts ?? [])
    .filter((line) => line.state !== "retracted" && line.verification !== "rejected")
    .sort((a, b) => a.t_start_ms - b.t_start_ms);

  return (
    <div>
      <Link
        href={`/portal/patients/${state.client.id}?tab=visits`}
        className="-ml-1 inline-flex min-h-11 items-center gap-2 text-[0.9375rem] underline-offset-4 hover:underline"
      >
        <ArrowLeft aria-hidden size={18} />
        {state.client.display_name}
      </Link>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">{state.label}</h1>
          <p className="mt-1 text-ink-2">
            {formatDate(state.started_at)}
            {ended ? "" : ". Still open, so more lines may arrive"}
          </p>
        </div>
        {ended ? null : (
          <Link href={`/session/${sessionId}`} className={buttonClass("solid")}>
            Return to the call
          </Link>
        )}
      </div>

      <Visit clientId={state.client.id} name={state.client.display_name.split(" ")[0]} lines={lines} />

      {/* The conclusions first. What they rest on is beside them, not behind a link. */}
      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="space-y-6">
          <section aria-labelledby="summary-title" className={card}>
            <h2 id="summary-title" className="mb-3 text-xl font-semibold">
              Summary
            </h2>
            <SummaryEditor sessionId={sessionId} ended={ended} />
          </section>
          <section aria-labelledby="notes-title" className={card}>
            <h2 id="notes-title" className="text-xl font-semibold">
              Your notes
            </h2>
            <SessionNotes sessionId={sessionId} clientId={state.client.id} />
          </section>
        </div>
        <section aria-labelledby="transcript-title" className={card}>
          <h2 id="transcript-title" className="mb-3 text-xl font-semibold">
            What was said
          </h2>
          {transcript.loading ? (
            <Skeleton label="Loading the transcript" />
          ) : transcript.error && !transcript.data ? (
            <LoadError error={transcript.error} what="The transcript" onRetry={transcript.reload} />
          ) : lines.length ? (
            <Lines lines={lines} />
          ) : (
            <p className="text-ink-2">Nothing was said in this session.</p>
          )}
        </section>
      </div>
    </div>
  );
}

/** The visit in one picture: the feelings said, in the order they came. */
function Visit({ clientId, name, lines }: { clientId: string; name: string; lines: Transcript[] }) {
  const story = useApi<Story>(`/clients/${clientId}/story`);
  const said = new Map(lines.map((line) => [line.utterance_id, line]));
  const felt: Felt[] = (story.data?.points ?? []).flatMap((point) => {
    const line = said.get(point.utterance_id);
    return line && point.origin !== "suggested" ? [{ point, at: line.t_start_ms, text: line.text }] : [];
  });
  if (!felt.length) return null;
  const kinds = [...new Map(felt.map(({ point }) => [point.value, point])).values()];
  return (
    <section aria-labelledby="visit-title" className={`mt-8 grid grid-cols-[minmax(0,1fr)] items-center gap-x-10 gap-y-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] ${card}`}>
      <div>
        <h2 id="visit-title" className="text-xl font-semibold">
          What {name} said they felt
        </h2>
        <ul className="mt-3 flex flex-wrap gap-2">
          {kinds.map((point) => (
            <li key={point.value} className={`flex min-w-0 items-center gap-1 rounded-control border px-2 py-0.5 text-[0.9375rem] font-medium ${chipClass(point)}`}>
              <ChipLabel point={point} />
            </li>
          ))}
        </ul>
      </div>
      <FeelingLine felt={felt} />
    </section>
  );
}

function Lines({ lines }: { lines: Transcript[] }) {
  return (
    <ul className="space-y-4">
      {lines.map((line) => (
        <li key={line.utterance_id}>
          <p className="flex flex-wrap items-center gap-x-3 text-[0.9375rem] text-ink-2">
            <span className={`font-semibold ${line.speaker === "client" ? "text-mint-deep" : "text-ink"}`}>{line.speaker_name}</span>
            <span className="tabular-nums">{formatClock(line.t_start_ms)}</span>
            {line.state === "corrected" ? <span>Corrected</span> : null}
          </p>
          <p className="max-w-[65ch] text-lg leading-7 [overflow-wrap:anywhere]">{line.text}</p>
        </li>
      ))}
    </ul>
  );
}
