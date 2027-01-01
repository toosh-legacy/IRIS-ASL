"use client";

import { CheckCircle, Plus, Trash } from "@phosphor-icons/react";
import { useState } from "react";
import { LoadError, inputClass } from "@/components/ui/page-shell";
import { useApi } from "@/lib/use-api";
import { Button } from "@/components/ui/button";
import { RequestError, api } from "@/lib/api";
import type { Summary, SummaryItem } from "@/lib/types";
import { formatDate } from "@/lib/format";

export function SummaryEditor({ sessionId, ended }: { sessionId: string; ended: boolean }) {
  const summary = useApi<Summary>(`/sessions/${sessionId}/summary`);
  /** The answer to the last save, shown until the reload catches up with it. */
  const [saved, setSaved] = useState<Summary | null>(null);
  if (summary.loading)
    return (
      <p role="status" className="text-ink-2">
        Writing the draft
      </p>
    );
  if (!summary.data)
    return summary.error ? <LoadError error={summary.error} what="The summary" onRetry={summary.reload} /> : null;
  const newer = saved?.session_id === summary.data.session_id && saved.revision > summary.data.revision;
  const shown = newer ? saved : summary.data;
  return (
    <Editor
      // A new revision from the server replaces the local draft.
      key={shown.revision}
      summary={shown}
      ended={ended}
      onSaved={setSaved}
      onReload={summary.reload}
    />
  );
}

/** Checks a draft before it is sent: every evidence line must cite at least one source. */
function summaryProblem(items: SummaryItem[]): string | null {
  if (items.some((item) => !item.text.trim())) return "One line is empty. Write it or remove it.";
  if (items.some((item) => item.origin === "evidence" && !item.source_utterance_ids.length))
    return "One line has lost its source. Remove it.";
  return null;
}

/** The draft starts its lines with what each is for, such as "Mood and why". */
const LABEL = /^(In short|Mood and why|What changed|Wants|To follow up|Moods, in order|Topic|Client|Stated goal|Reported feeling[^:“]*): /;

function Line({ text }: { text: string }) {
  const label = LABEL.exec(text)?.[1];
  if (!label) return text;
  return (
    <>
      <strong className="font-semibold">{label}:</strong>
      {text.slice(label.length + 1)}
    </>
  );
}

interface EditorProps {
  summary: Summary;
  ended: boolean;
  onSaved: (saved: Summary) => void;
  onReload: () => void;
}

/** The summary to read, or the same lines to change. Never both at once. */
function Editor({ summary, ended, onSaved, onReload }: EditorProps) {
  /** Null while it is only being read. */
  const [draft, setDraft] = useState<SummaryItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const approved = summary.status === "approved";

  async function save(items: SummaryItem[], status: Summary["status"]) {
    const found = summaryProblem(items);
    if (found) return setProblem(found);
    setBusy(true);
    setProblem(null);
    try {
      const saved = await api<Summary>(`/sessions/${summary.session_id}/summary`, {
        method: "PATCH",
        body: {
          items: items.map((item) => ({ ...item, text: item.text.trim() })),
          status,
          expected_revision: summary.revision,
        },
      });
      setDraft(null);
      onSaved(saved);
      onReload();
    } catch (cause) {
      if (cause instanceof RequestError && cause.status === 409) {
        setProblem(
          "The transcript changed while you were editing, so this draft is out of date. Copy anything you need, then load the new draft.",
        );
      } else setProblem(cause instanceof RequestError ? cause.message : "The summary was not saved. Try again.");
    } finally {
      setBusy(false);
    }
  }
  const warning = problem ? (
    <div role="alert" className="max-w-prose space-y-2 text-[0.9375rem]">
      <p>{problem}</p>
      {problem.startsWith("The transcript changed") ? <Button onClick={onReload}>Load the new draft</Button> : null}
    </div>
  ) : null;

  if (draft)
    return (
      <div className="space-y-4">
        <ul className="space-y-3">
          {draft.map((item, index) => (
            <li key={item.id} className="flex items-start gap-1">
              <textarea
                aria-label={`Summary line ${index + 1}`}
                autoFocus={index === draft.length - 1 && !item.text}
                rows={2}
                maxLength={1000}
                value={item.text}
                onChange={(event) => setDraft(draft.map((one) => (one.id === item.id ? { ...one, text: event.target.value } : one)))}
                className={`${inputClass} py-2.5 leading-6`}
              />
              <Button variant="ghost" size="icon" aria-label={`Remove line ${index + 1}`} onClick={() => setDraft(draft.filter((one) => one.id !== item.id))}>
                <Trash aria-hidden size={18} />
              </Button>
            </li>
          ))}
        </ul>
        <Button onClick={() => setDraft([...draft, { id: crypto.randomUUID(), text: "", source_utterance_ids: [], origin: "clinician" }])}>
          <Plus aria-hidden size={18} />
          Add a line
        </Button>
        {warning}
        <div className="flex flex-wrap gap-3 border-t border-paper-line pt-4">
          <Button variant="solid" disabled={busy} onClick={() => save(draft, "draft")}>
            Save
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setDraft(null);
              setProblem(null);
            }}
          >
            Cancel
          </Button>
        </div>
      </div>
    );
  return (
    <div className="space-y-4">
      {summary.items.length && !approved ? (
        <p className="text-[0.9375rem] text-ink-2">Drafted from the whole transcript. Check it against what was said, then approve it.</p>
      ) : null}
      {summary.items.length ? (
        <ul className="list-disc space-y-2 pl-5 marker:text-mint-deep">
          {summary.items.map((item) => (
            <li key={item.id} className="max-w-[65ch] leading-7 [overflow-wrap:anywhere]">
              <Line text={item.text} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-ink-2">Nothing to sum up yet. You can still write it yourself.</p>
      )}
      {warning}
      <div className="flex flex-wrap items-center gap-3">
        {ended && !approved && summary.items.length ? (
          <Button variant="solid" disabled={busy} onClick={() => save(summary.items, "approved")}>
            Approve
          </Button>
        ) : null}
        <Button onClick={() => setDraft(summary.items)}>Edit</Button>
        <p role="status" className="flex items-center gap-2 text-[0.9375rem] text-ink-2">
          {approved ? (
            <>
              <CheckCircle aria-hidden size={18} className="text-mint-deep" />
              Approved {formatDate(summary.updated_at)}
            </>
          ) : (
            "Draft"
          )}
        </p>
      </div>
    </div>
  );
}
