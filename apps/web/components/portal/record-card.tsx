"use client";

import { Eye, ListChecks, Lock, NotePencil, Pill, type Icon } from "@phosphor-icons/react";
import { useState } from "react";
import { formatDate } from "@/components/evidence/format";
import { Button } from "@/components/ui/button";
import { RequestError, api } from "@/lib/api";
import type { PatientRecord, RecordKind } from "@/lib/types";
import { RecordForm } from "./record-form";

export const RECORD_KINDS: Record<RecordKind, { label: string; Icon: Icon }> = {
  meeting_note: { label: "Meeting note", Icon: NotePencil },
  prescription: { label: "Prescription", Icon: Pill },
  plan: { label: "Plan", Icon: ListChecks },
};

/** One record. With `onChanged`, its author can edit, publish, take back or delete it. */
export function RecordCard({
  record,
  bare = false,
  reader,
  onChanged,
}: {
  record: PatientRecord;
  bare?: boolean;
  /** The patient's name, on the page where the therapist sees both kinds. */
  reader?: string;
  onChanged?: () => void;
}) {
  const [mode, setMode] = useState<"view" | "edit" | "delete">("view");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { label, Icon } = RECORD_KINDS[record.kind];

  async function send(change: { publish: boolean } | null) {
    setBusy(true);
    setProblem(null);
    try {
      await api(`/records/${record.id}`, change ? { method: "PATCH", body: change } : { method: "DELETE" });
      onChanged?.();
    } catch (cause) {
      setProblem(cause instanceof RequestError ? cause.message : "That did not work. Try again.");
    } finally {
      setBusy(false);
      setMode("view");
    }
  }

  if (mode === "edit")
    return (
      <RecordForm
        clientId={record.client_id}
        record={record}
        onClose={() => setMode("view")}
        onSaved={() => {
          setMode("view");
          onChanged?.();
        }}
      />
    );
  const facts = [
    label,
    record.meeting_title,
    record.published_at ? `shared ${formatDate(record.published_at)}` : `written ${formatDate(record.created_at)}`,
  ].filter(Boolean);
  return (
    <div className={bare ? "" : "flex gap-4"}>
      {bare ? null : (
        <span className="flex size-11 shrink-0 items-center justify-center rounded-control bg-mint/30">
          <Icon aria-hidden size={24} />
        </span>
      )}
      <div className="min-w-0 flex-1">
        {bare ? null : <h3 className="text-lg font-semibold [overflow-wrap:anywhere]">{record.title}</h3>}
        <p className="text-[0.9375rem] text-ink-2">{facts.join(", ")}</p>
        {reader ? (
          <p className="mt-1 flex items-center gap-1.5 text-[0.9375rem] font-medium">
            {record.published_at ? <Eye aria-hidden size={18} className="text-mint-deep" /> : <Lock aria-hidden size={18} className="text-ink-2" />}
            {record.published_at ? `${reader} can read this` : "Only you can read this"}
          </p>
        ) : null}
        <p className="mt-2 max-w-prose leading-7 whitespace-pre-line [overflow-wrap:anywhere]">{record.body}</p>
        {onChanged && record.mine ? (
          <div className="-ml-4 flex flex-wrap">
            {mode === "delete" ? (
              <>
                <Button variant="ghost" autoFocus className="text-stop-deep" disabled={busy} onClick={() => send(null)}>
                  Delete for good
                </Button>
                <Button variant="ghost" onClick={() => setMode("view")}>
                  Keep
                </Button>
              </>
            ) : (
              <>
                <Button variant="ghost" disabled={busy} onClick={() => send({ publish: !record.published_at })}>
                  {record.published_at ? "Stop sharing" : `Share with ${reader ?? "patient"}`}
                  <span className="sr-only"> {record.title}</span>
                </Button>
                <Button variant="ghost" onClick={() => setMode("edit")}>
                  Edit<span className="sr-only"> {record.title}</span>
                </Button>
                <Button variant="ghost" className="text-stop-deep" onClick={() => setMode("delete")}>
                  Delete<span className="sr-only"> {record.title}</span>
                </Button>
              </>
            )}
          </div>
        ) : null}
        {problem ? (
          <p role="alert" className="mt-2">
            {problem}
          </p>
        ) : null}
      </div>
    </div>
  );
}
