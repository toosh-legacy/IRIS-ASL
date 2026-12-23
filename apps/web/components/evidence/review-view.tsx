"use client";

import Link from "next/link";
import { useState } from "react";
import { OwnLine } from "@/components/insights/own-lines";
import { LoadError, PageShell, Skeleton } from "@/components/insights/page-shell";
import { SessionNotes } from "@/components/insights/session-notes";
import { useApi } from "@/components/insights/use-api";
import { Button, buttonClass } from "@/components/ui/button";
import type { Evidence, Role, SessionState, Transcript } from "@/lib/types";
import { VerificationStatus } from "./evidence-detail";
import { formatClock, formatDate, transcriptToEvidence } from "./format";
import { SourceDrawer } from "./source-drawer";
import { SummaryEditor } from "./summary-editor";

export function ReviewView({ sessionId }: { sessionId: string }) {
  return (
    <PageShell title="Session review">
      {(identity) => <ReviewBody sessionId={sessionId} role={identity.user.role} />}
    </PageShell>
  );
}

function ReviewBody({ sessionId, role }: { sessionId: string; role: Role }) {
  const [version, setVersion] = useState(0);
  const session = useApi<SessionState>(`/sessions/${sessionId}`, version);
  const transcript = useApi<{ transcripts: Transcript[] }>(`/sessions/${sessionId}/transcript`, version);
  const clientId = session.data?.client.id;
  const history = useApi<{ evidence: Evidence[] }>(clientId ? `/clients/${clientId}/evidence` : null, version);
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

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
  const therapist = role === "therapist";
  const refresh = () => setVersion((n) => n + 1);
  const lines = (transcript.data?.transcripts ?? []).filter(
    (line) => line.state !== "retracted" && line.verification !== "rejected",
  );
  const saved = lines.filter((line) => line.persisted);
  const unsaved = lines.filter((line) => !line.persisted);
  const sources: Record<string, Evidence> = {};
  for (const line of lines)
    sources[line.utterance_id] = transcriptToEvidence(line, { label: state.label, started_at: state.started_at });
  for (const item of history.data?.evidence ?? []) sources[item.utterance_id] = item;
  const openSource = (id: string) => {
    setSourceId(id);
    setOpen(true);
  };

  return (
    <div className="space-y-14">
      <div>
        <h1 className="text-3xl font-semibold">Review of {state.label}</h1>
        <p className="mt-3 max-w-prose text-ink-2">
          {formatDate(state.started_at)}
          {therapist ? `, with ${state.client.display_name}` : ""}.{" "}
          {ended
            ? "The session has ended and all processing has stopped."
            : "This session is still open, so more lines may arrive."}
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          {!ended ? (
            <>
              <Link href={`/session/${sessionId}`} className={buttonClass("solid")}>
                Return to the session
              </Link>
              <Button onClick={refresh}>Load new lines</Button>
            </>
          ) : null}
          {therapist && clientId ? (
            <Link href={`/graph/${clientId}`} className={buttonClass("quiet")}>
              Open EvidenceChain
            </Link>
          ) : null}
          <Link href={therapist ? `/portal/patients/${state.client.id}` : "/portal"} className={buttonClass("quiet")}>
            {therapist ? "Back to the patient" : "Back to home"}
          </Link>
        </div>
      </div>

      <div className={therapist ? "grid gap-14 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:gap-16" : ""}>
        <div className="space-y-14">
          <section aria-labelledby="approved-title">
            <h2 id="approved-title" className="text-xl font-semibold">
              Approved transcript
            </h2>
            <p className="mt-1 mb-4 max-w-prose text-ink-2">Lines their speaker confirmed and chose to save.</p>
            {transcript.loading ? (
              <Skeleton label="Loading the transcript" />
            ) : transcript.error && !transcript.data ? (
              <LoadError error={transcript.error} what="The transcript" onRetry={transcript.reload} />
            ) : saved.length ? (
              <Lines lines={saved} role={role} onOpen={openSource} onChanged={refresh} />
            ) : (
              <p className="max-w-prose border-t border-paper-line py-5 text-ink-2">
                Nothing from this session has been saved.
                {unsaved.length ? " Lines waiting for review are listed below." : ""}
              </p>
            )}
          </section>

          {unsaved.length ? (
            <section aria-labelledby="unreviewed-title">
              <h2 id="unreviewed-title" className="text-xl font-semibold">
                Not saved
              </h2>
              <p className="mt-1 mb-4 max-w-prose text-ink-2">
                {therapist
                  ? "Only the person who said a line can confirm it. The signer's lines stay out of the summary and history until then, and are dropped if they are never reviewed."
                  : "Confirm the lines that are right and correct the ones that are not. Lines you leave here are never added to your history."}
              </p>
              <Lines lines={unsaved} role={role} onOpen={openSource} onChanged={refresh} unsaved />
            </section>
          ) : null}
        </div>

        {therapist ? (
          <div className="space-y-14">
            <section aria-labelledby="summary-title">
              <h2 id="summary-title" className="text-xl font-semibold">
                Session summary
              </h2>
              <p className="mt-1 mb-4 max-w-prose text-ink-2">
                Drafted from approved lines only. Each line names its source, so check it against the words before you
                approve.
              </p>
              <SummaryEditor
                sessionId={sessionId}
                version={version}
                ended={ended}
                sources={sources}
                onOpen={openSource}
              />
            </section>
            <section aria-labelledby="notes-title">
              <h2 id="notes-title" className="text-xl font-semibold">
                Your notes
              </h2>
              <p className="mt-1 mb-2 max-w-prose text-ink-2">Notes are yours, and private until you publish one. They never change the transcript.</p>
              <SessionNotes sessionId={sessionId} clientId={state.client.id} />
            </section>
          </div>
        ) : null}
      </div>
      <SourceDrawer
        tone="light"
        evidence={sourceId ? (sources[sourceId] ?? null) : null}
        open={open}
        onOpenChange={setOpen}
      />
    </div>
  );
}

function Lines({
  lines,
  role,
  unsaved = false,
  onOpen,
  onChanged,
}: {
  lines: Transcript[];
  role: Role;
  unsaved?: boolean;
  onOpen: (id: string) => void;
  onChanged: () => void;
}) {
  return (
    <ul className="border-t border-paper-line">
      {lines.map((line) => {
        const record = { verification: line.verification, corrected: line.state === "corrected" };
        if (line.speaker === role) {
          return (
            <OwnLine
              key={line.utterance_id}
              id={line.utterance_id}
              text={line.text}
              clock={line.t_start_ms}
              revision={line.revision}
              record={record}
              asked={line.clarification_requested}
              unsaved={unsaved}
              onChanged={onChanged}
            />
          );
        }
        return (
          <li key={line.utterance_id} className="border-b border-paper-line py-5">
            <p className="max-w-[65ch] text-lg leading-7 [overflow-wrap:anywhere]">{line.text}</p>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-4 text-[0.9375rem] text-ink-2">
              <span>
                {line.speaker_name}, at <span className="tabular-nums">{formatClock(line.t_start_ms)}</span>
              </span>
              <VerificationStatus record={record} />
              {!unsaved ? (
                <button
                  type="button"
                  onClick={() => onOpen(line.utterance_id)}
                  className="min-h-11 text-mint-deep underline underline-offset-4"
                >
                  Open source<span className="sr-only"> for the line at {formatClock(line.t_start_ms)}</span>
                </button>
              ) : null}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
