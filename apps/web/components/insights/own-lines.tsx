"use client";

import { CheckCircle, PencilSimple } from "@phosphor-icons/react";
import { useState } from "react";
import { VerificationStatus } from "@/components/evidence/evidence-detail";
import { formatClock, formatDate } from "@/components/evidence/format";
import { groupBySession } from "@/components/evidence/graph-model";
import { Button } from "@/components/ui/button";
import { RequestError, api } from "@/lib/api";
import type { Evidence, SessionSummary, Transcript } from "@/lib/types";
import { LoadError, Skeleton, inputClass } from "./page-shell";
import { useApi } from "./use-api";

/** Newest first, and a year of sessions must not bury the ones just held. */
const FEW = 4;

/** The signer's own saved words. Nothing derived from them is shown here. */
export function OwnLines({ clientId }: { clientId: string }) {
  const { data, error, loading, reload } = useApi<{ evidence: Evidence[] }>(`/clients/${clientId}/evidence`);
  const sessions = useApi<{ sessions: SessionSummary[] }>(`/clients/${clientId}/sessions?limit=100`);
  const [everything, setEverything] = useState(false);
  if (loading) return <Skeleton label="Loading your lines" />;
  if (error && !data) return <LoadError error={error} what="Your lines" onRetry={reload} />;
  const own = (data?.evidence ?? []).filter((line) => line.speaker === "client");
  if (!own.length) {
    return (
      <div className="max-w-prose border-t border-paper-line py-8">
        <p className="font-semibold">You have no saved lines</p>
        <p className="mt-1 text-ink-2">
          During a session, a caption is saved only when you confirm or correct it and have allowed saving. Lines you
          save appear here, where you can change or delete them.
        </p>
      </div>
    );
  }
  const held = groupBySession(own).reverse();
  return (
    <>
      <ol className="space-y-10">
        {(everything ? held : held.slice(0, FEW)).map((session) => (
          <li key={session.id}>
            <h3 className="text-lg font-semibold">
              {session.label}
              <span className="ml-3 text-[0.9375rem] font-normal text-ink-2">{formatDate(session.occurred_at)}</span>
            </h3>
            <SessionMemory
              session={sessions.data?.sessions.find((item) => item.id === session.id)}
              onChanged={sessions.reload}
            />
            <ul className="mt-3 border-t border-paper-line">
              {session.lines.map((line) => (
                <OwnLine
                  key={line.utterance_id}
                  id={line.utterance_id}
                  text={line.text}
                  clock={line.t_start_ms}
                  revision={line.revision}
                  record={line}
                  onChanged={reload}
                />
              ))}
            </ul>
          </li>
        ))}
      </ol>
      {held.length > FEW ? (
        <Button className="mt-8" aria-expanded={everything} onClick={() => setEverything(!everything)}>
          {everything ? "Show fewer sessions" : `Show all ${held.length} sessions`}
        </Button>
      ) : null}
    </>
  );
}

/** The same choice as "Use in memory search" at setup, still open after the session is over. */
function SessionMemory({ session, onChanged }: { session: SessionSummary | undefined; onChanged: () => void }) {
  // Until something is chosen here, what the server says. Never a remount, which would drop keyboard focus.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  if (!session) return null;
  const allowed = chosen ?? session.memory_allowed;
  async function change(next: boolean) {
    setChosen(next);
    setProblem(null);
    try {
      await api(`/sessions/${session!.id}/consent`, { body: { scopes: { memory_retrieval: next } } });
      onChanged();
    } catch (cause) {
      setChosen(!next);
      setProblem(cause instanceof RequestError ? cause.message : "That was not saved. Try again.");
    }
  }
  return (
    <>
      <label className="mt-1 flex min-h-11 w-fit items-center gap-3">
        <input
          type="checkbox"
          role="switch"
          checked={allowed}
          onChange={(event) => change(event.target.checked)}
          className="size-5 accent-mint-deep"
        />
        My therapist can look back at {session.label}
      </label>
      {problem ? <p role="alert">{problem}</p> : null}
    </>
  );
}

/** One line in its speaker's hands. Used for saved history and for the lines left after a session. */
export function OwnLine({
  id,
  text,
  clock,
  revision,
  record,
  asked = false,
  unsaved = false,
  onChanged,
}: {
  id: string;
  text: string;
  clock: number;
  revision: number;
  record: Pick<Evidence, "verification" | "corrected">;
  /** The therapist asked the signer to check this line. */
  asked?: boolean;
  /** Still only in session memory: it can be confirmed. */
  unsaved?: boolean;
  onChanged: () => void;
}) {
  const [mode, setMode] = useState<"view" | "edit" | "delete">("view");
  const [draft, setDraft] = useState(text);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function send(action: "confirm" | "correct" | "delete") {
    setBusy(true);
    setProblem(null);
    try {
      if (action === "delete") await api(`/utterances/${id}`, { method: "DELETE" });
      else {
        await api<Transcript>(`/utterances/${id}`, {
          method: "PATCH",
          body: { action, expected_revision: revision, ...(action === "correct" ? { text: draft.trim() } : {}) },
        });
      }
      setMode("view");
      onChanged();
    } catch (cause) {
      if (cause instanceof RequestError && cause.code === "stale_revision") {
        setProblem("This line changed somewhere else. The newest version is loading, so check it and try again.");
        setMode("view");
        onChanged();
      } else setProblem(cause instanceof RequestError ? cause.message : "That did not work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const at = <span className="sr-only"> the line at {formatClock(clock)}</span>;
  return (
    <li className="@container border-b border-paper-line py-5">
      {mode === "edit" ? (
        <form
          className="max-w-prose space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void send("correct");
          }}
        >
          <label htmlFor={`edit-${id}`} className="block font-medium">
            What you meant
          </label>
          <textarea
            id={`edit-${id}`}
            autoFocus
            rows={3}
            maxLength={2000}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            className={`${inputClass} py-2.5 text-lg leading-7`}
          />
          <p className="text-[0.9375rem] text-ink-2">The old wording is replaced, along with anything drawn from it.</p>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" variant="solid" disabled={busy || !draft.trim() || draft.trim() === text}>
              {busy ? "Saving" : "Save correction"}
            </Button>
            <Button variant="ghost" onClick={() => setMode("view")}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-3 @2xl:flex-row @2xl:items-start @2xl:justify-between @2xl:gap-10">
          <div>
            <p className="max-w-[65ch] text-lg leading-7 [overflow-wrap:anywhere]">{text}</p>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-4 text-[0.9375rem] text-ink-2">
              <span className="tabular-nums">At {formatClock(clock)}</span>
              <VerificationStatus record={record} />
              {asked ? <span className="text-amber-deep">Your therapist asked you to check this</span> : null}
            </p>
          </div>
          {mode === "view" ? (
            <div className="-ml-4 flex shrink-0 flex-wrap gap-x-1 @2xl:ml-0">
              {unsaved ? (
                <Button variant="ghost" disabled={busy} onClick={() => send("confirm")}>
                  <CheckCircle aria-hidden size={18} />
                  Confirm
                  {at}
                </Button>
              ) : null}
              <Button
                variant="ghost"
                onClick={() => {
                  setDraft(text);
                  setMode("edit");
                }}
              >
                <PencilSimple aria-hidden size={18} />
                Correct
                {at}
              </Button>
              <Button variant="ghost" className="text-stop-deep" onClick={() => setMode("delete")}>
                Delete
                {at}
              </Button>
            </div>
          ) : (
            <div className="max-w-xs shrink-0 space-y-3">
              <p className="text-[0.9375rem]">
                This removes the line and everything drawn from it. It can&apos;t be undone.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  autoFocus
                  className="border-stop-deep text-stop-deep"
                  disabled={busy}
                  onClick={() => send("delete")}
                >
                  {busy ? "Deleting" : "Delete permanently"}
                </Button>
                <Button variant="ghost" onClick={() => setMode("view")}>
                  Keep
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
      {problem ? (
        <p role="alert" className="mt-3 text-[0.9375rem]">
          {problem}
        </p>
      ) : null}
    </li>
  );
}
