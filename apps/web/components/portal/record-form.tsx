"use client";

import { useState } from "react";
import { formatDate } from "@/components/evidence/format";
import { inputClass } from "@/components/insights/page-shell";
import { Button } from "@/components/ui/button";
import { RequestError, api } from "@/lib/api";
import type { Meeting, PatientRecord, RecordKind } from "@/lib/types";

const KINDS: [RecordKind, string][] = [
  ["meeting_note", "Meeting note"],
  ["prescription", "Prescription"],
  ["plan", "Plan"],
];

/** Writes a new record, or edits one in place. Who can see it is part of the button, not a setting. */
export function RecordForm({
  clientId,
  record,
  meetings = [],
  onSaved,
  onClose,
}: {
  clientId: string;
  record?: PatientRecord;
  meetings?: Meeting[];
  onSaved: (record: PatientRecord) => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<RecordKind>(record?.kind ?? "meeting_note");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const label = "grid gap-1.5 text-[0.9375rem] font-medium";
  const field = `${inputClass} font-normal`;

  async function save(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const publish = (event.nativeEvent.submitter as HTMLButtonElement | null)?.value === "publish";
    const text = { title: form.get("title"), body: form.get("body") };
    setBusy(true);
    setProblem(null);
    try {
      onSaved(
        await (record
          ? api<PatientRecord>(`/records/${record.id}`, { method: "PATCH", body: text })
          : api<PatientRecord>(`/clients/${clientId}/records`, {
              body: { ...text, kind, publish, meeting_id: form.get("meeting") || null },
            })),
      );
    } catch (cause) {
      setProblem(cause instanceof RequestError ? cause.message : "The record was not saved. Try again.");
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={save}
      aria-label={record ? `Edit ${record.title}` : "Write a record"}
      className="space-y-4 rounded-panel border border-paper-line bg-white p-5"
    >
      {record ? null : (
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={label}>
            Kind
            <select value={kind} onChange={(event) => setKind(event.target.value as RecordKind)} className={field} autoFocus>
              {KINDS.map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            Attach to a meeting
            <select name="meeting" className={field}>
              <option value="">No meeting</option>
              {meetings.toReversed().map((meeting) => (
                <option key={meeting.id} value={meeting.id}>
                  {meeting.title}, {formatDate(meeting.starts_at)}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <label className={label}>
        Title
        <input name="title" required maxLength={120} defaultValue={record?.title} className={field} />
      </label>
      <label className={label}>
        Text
        <textarea name="body" required rows={5} maxLength={8000} defaultValue={record?.body} className={`${field} py-2.5 leading-7`} />
      </label>
      {kind === "prescription" ? (
        <p className="text-[0.9375rem] text-ink-2">
          This is a copy for the patient to read. It is not sent to a pharmacy.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-3">
        {record ? (
          <Button type="submit" variant="solid" disabled={busy}>
            {busy ? "Saving" : "Save changes"}
          </Button>
        ) : (
          <>
            <Button type="submit" value="publish" variant="solid" disabled={busy}>
              Publish to patient
            </Button>
            <Button type="submit" value="personal" disabled={busy}>
              Keep personal
            </Button>
          </>
        )}
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
      {problem ? <p role="alert">{problem}</p> : null}
    </form>
  );
}
