"use client";

import { CheckCircle, Plus } from "@phosphor-icons/react";
import { useState } from "react";
import { LoadError, inputClass } from "@/components/insights/page-shell";
import { useApi } from "@/components/insights/use-api";
import { Button } from "@/components/ui/button";
import { RequestError, api } from "@/lib/api";
import type { Evidence, Summary, SummaryItem } from "@/lib/types";
import { formatClock, formatDate } from "./format";

export function SummaryEditor({
  sessionId,
  version,
  ended,
  sources,
  onOpen,
}: {
  sessionId: string;
  /** Changes when the transcript does, because a deleted line takes its summary lines with it. */
  version: number;
  ended: boolean;
  sources: Record<string, Evidence>;
  onOpen: (utteranceId: string) => void;
}) {
  const summary = useApi<Summary>(`/sessions/${sessionId}/summary`, version);
  if (summary.loading)
    return (
      <p role="status" className="text-ink-2">
        Drafting from the approved lines
      </p>
    );
  if (!summary.data)
    return summary.error ? <LoadError error={summary.error} what="The summary" onRetry={summary.reload} /> : null;
  return (
    <Editor
      // A new revision from the server replaces the local draft.
      key={summary.data.revision}
      summary={summary.data}
      ended={ended}
      sources={sources}
      onOpen={onOpen}
      onSaved={summary.reload}
    />
  );
}

/** Checks a draft before it is sent: every evidence line must cite at least one source. */
export function summaryProblem(items: SummaryItem[]): string | null {
  if (items.some((item) => !item.text.trim())) return "One line is empty. Write it or remove it.";
  if (items.some((item) => item.origin === "evidence" && !item.source_utterance_ids.length))
    return "One line has lost its source. Remove it.";
  return null;
}

function Editor({
  summary,
  ended,
  sources,
  onOpen,
  onSaved,
}: {
  summary: Summary;
  ended: boolean;
  sources: Record<string, Evidence>;
  onOpen: (utteranceId: string) => void;
  onSaved: () => void;
}) {
  const [items, setItems] = useState(summary.items);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const dirty = JSON.stringify(items) !== JSON.stringify(summary.items);
  const approved = summary.status === "approved" && !dirty;

  const change = (id: string, text: string) =>
    setItems((all) => all.map((item) => (item.id === id ? { ...item, text } : item)));

  async function save(status: Summary["status"]) {
    const found = summaryProblem(items);
    if (found) return setProblem(found);
    setBusy(true);
    setProblem(null);
    try {
      await api<Summary>(`/sessions/${summary.session_id}/summary`, {
        method: "PATCH",
        body: {
          items: items.map((item) => ({ ...item, text: item.text.trim() })),
          status,
          expected_revision: summary.revision,
        },
      });
      setEditing(null);
      onSaved();
    } catch (cause) {
      if (cause instanceof RequestError && cause.status === 409) {
        setProblem(
          "The approved lines changed while you were editing, so this draft is out of date. Copy anything you need, then load the new draft.",
        );
      } else setProblem(cause instanceof RequestError ? cause.message : "The summary was not saved. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {items.length ? (
        <ul className="border-t border-paper-line">
          {items.map((item) => (
            <li key={item.id} className="border-b border-paper-line py-4">
              {editing === item.id ? (
                <>
                  <label htmlFor={`item-${item.id}`} className="sr-only">
                    Summary line
                  </label>
                  <textarea
                    id={`item-${item.id}`}
                    autoFocus
                    rows={3}
                    maxLength={1000}
                    value={item.text}
                    onChange={(event) => change(item.id, event.target.value)}
                    className={`${inputClass} py-2.5 leading-6`}
                  />
                </>
              ) : (
                <p className="max-w-[65ch] leading-7 [overflow-wrap:anywhere]">{item.text || "Empty line"}</p>
              )}
              <div className="mt-1 flex flex-wrap items-center gap-x-4 text-[0.9375rem]">
                {item.origin === "clinician" && !item.source_utterance_ids.length ? (
                  <span className="text-ink-2">Written by the therapist, no transcript source</span>
                ) : (
                  item.source_utterance_ids.map((id) => {
                    const source = sources[id];
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => onOpen(id)}
                        className="min-h-11 text-left text-mint-deep underline underline-offset-4"
                      >
                        <span className="sr-only">Open </span>
                        {source ? `Source: ${source.session_label}, ${formatClock(source.t_start_ms)}` : "Source"}
                      </button>
                    );
                  })
                )}
                {item.origin === "clinician" && item.source_utterance_ids.length ? (
                  <span className="text-ink-2">Worded by the therapist</span>
                ) : null}
                <span className="ml-auto flex">
                  <button
                    type="button"
                    className="min-h-11 px-2 underline underline-offset-4"
                    onClick={() => setEditing(editing === item.id ? null : item.id)}
                  >
                    {editing === item.id ? "Done" : "Edit"}
                    <span className="sr-only"> line {items.indexOf(item) + 1}</span>
                  </button>
                  <button
                    type="button"
                    className="min-h-11 px-2 underline underline-offset-4"
                    onClick={() => setItems((all) => all.filter((other) => other.id !== item.id))}
                  >
                    Remove<span className="sr-only"> line {items.indexOf(item) + 1}</span>
                  </button>
                </span>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="max-w-prose border-t border-paper-line pt-5 text-ink-2">
          There are no approved lines to draft from. You can still add a line of your own.
        </p>
      )}

      <Button
        onClick={() => {
          const id = crypto.randomUUID();
          setItems((all) => [...all, { id, text: "", source_utterance_ids: [], origin: "clinician" }]);
          setEditing(id);
        }}
      >
        <Plus aria-hidden size={18} />
        Add a line
      </Button>

      <div className="space-y-3 border-t border-paper-line pt-5">
        <p role="status" className="flex items-center gap-2 text-[0.9375rem]">
          {approved ? (
            <>
              <CheckCircle aria-hidden size={18} className="text-mint-deep" />
              Approved {formatDate(summary.updated_at)}
            </>
          ) : dirty ? (
            "You have changes that are not saved"
          ) : (
            "Draft, not approved"
          )}
        </p>
        {problem ? (
          <div role="alert" className="max-w-prose space-y-2 text-[0.9375rem]">
            <p>{problem}</p>
            {problem.startsWith("The approved lines changed") ? (
              <Button onClick={onSaved}>Load the new draft</Button>
            ) : null}
          </div>
        ) : null}
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => save("draft")} disabled={busy || !dirty}>
            Save draft
          </Button>
          <Button
            variant="solid"
            onClick={() => save("approved")}
            disabled={busy || approved || !items.length || !ended}
          >
            Approve summary
          </Button>
        </div>
        {!ended ? (
          <p className="text-[0.9375rem] text-ink-2">You can approve the summary after the session ends.</p>
        ) : null}
        <p className="max-w-prose text-[0.9375rem] text-ink-2">
          Approving keeps this summary in SignMind only. Nothing is sent to a medical record.
        </p>
      </div>
    </div>
  );
}
