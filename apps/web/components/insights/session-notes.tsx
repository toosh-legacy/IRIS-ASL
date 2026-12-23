"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { RequestError, api } from "@/lib/api";
import { useIdentity } from "@/lib/session-store";
import type { Annotation, PatientRecord } from "@/lib/types";
import { useApi } from "./use-api";

const messageOf = (cause: unknown, fallback: string) => (cause instanceof RequestError ? cause.message : fallback);

export function SessionNotes({
  sessionId,
  clientId,
  dark = false,
}: {
  sessionId: string;
  clientId: string;
  dark?: boolean;
}) {
  const { data, error, loading, reload } = useApi<{ annotations: Annotation[] }>(`/sessions/${sessionId}/annotations`);
  const shared = useApi<{ records: PatientRecord[] }>(`/clients/${clientId}/records`);
  const identity = useIdentity();
  const [kind, setKind] = useState<Annotation["kind"]>("note");
  const [body, setBody] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | { problem: string }>("idle");
  const id = useId();
  const soft = dark ? "text-mist" : "text-ink-2";
  const rule = dark ? "border-line" : "border-paper-line";
  const field = dark
    ? "border-line-strong bg-slate placeholder:text-mist"
    : "border-[#7d8f89] bg-white placeholder:text-ink-2";

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!body.trim()) return;
    setStatus("saving");
    try {
      await api(`/sessions/${sessionId}/annotations`, { body: { body: body.trim(), kind } });
      setBody("");
      setStatus("saved");
      reload();
    } catch (cause) {
      setStatus({ problem: messageOf(cause, "The note was not saved. Your text is still here, so try again.") });
    }
  }

  return (
    <div className="space-y-4">
      <form onSubmit={save} className="space-y-3">
        <fieldset className="flex flex-wrap gap-x-5">
          <legend className="sr-only">Type of entry</legend>
          {(["note", "observation"] as const).map((value) => (
            <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2 text-[0.9375rem]">
              <input
                type="radio"
                name={`${id}-kind`}
                checked={kind === value}
                onChange={() => setKind(value)}
                className={`size-4 ${dark ? "accent-mint" : "accent-mint-deep"}`}
              />
              {value === "note" ? "Note" : "Observation"}
            </label>
          ))}
        </fieldset>
        <textarea
          aria-label={kind === "note" ? "Session note" : "Your observation"}
          value={body}
          onChange={(event) => {
            setBody(event.target.value);
            setStatus("idle");
          }}
          rows={3}
          maxLength={4000}
          placeholder={kind === "note" ? "Write a note" : "Write what you observed, in your own words"}
          className={`block w-full resize-y rounded-control border px-3 py-2.5 text-base leading-6 ${field}`}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant={dark ? "quiet" : "solid"} disabled={!body.trim() || status === "saving"}>
            {status === "saving" ? "Saving" : kind === "note" ? "Save note" : "Save observation"}
          </Button>
          <p role="status" className={`min-w-0 flex-1 text-sm ${soft}`}>
            {status === "saved" ? "Saved with your name." : typeof status === "object" ? status.problem : ""}
          </p>
        </div>
      </form>

      {error ? (
        <p className="text-sm">
          Notes did not load. {error.message}{" "}
          <button type="button" onClick={reload} className="min-h-11 underline underline-offset-4">
            Try again
          </button>
        </p>
      ) : loading ? (
        <p className={`text-sm ${soft}`}>Loading notes</p>
      ) : data?.annotations.length ? (
        <ul className={`divide-y border-t ${rule} ${dark ? "divide-line" : "divide-paper-line"}`}>
          {data.annotations.map((note) => (
            <NoteRow
              key={note.id}
              note={note}
              mine={note.author_name === identity?.user.display_name}
              soft={soft}
              field={field}
              published={shared.data?.records.some((r) => r.published_at && r.mine && r.body === note.body) ?? false}
              onPublish={async () => {
                await api(`/clients/${clientId}/records`, {
                  body: {
                    kind: "meeting_note",
                    title: note.kind === "note" ? "Meeting note" : "Observation",
                    body: note.body,
                    session_id: sessionId,
                    publish: true,
                  },
                });
                shared.reload();
              }}
              onChanged={reload}
            />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function NoteRow({
  note,
  mine,
  soft,
  field,
  published,
  onPublish,
  onChanged,
}: {
  note: Annotation;
  mine: boolean;
  soft: string;
  field: string;
  /** The patient can already read these exact words. */
  published: boolean;
  onPublish: () => Promise<void>;
  onChanged: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(method: "PATCH" | "DELETE") {
    setBusy(true);
    setProblem(null);
    try {
      await api(`/annotations/${note.id}`, { method, body: method === "PATCH" ? { body: draft?.trim() } : undefined });
      setDraft(null);
      onChanged();
    } catch (cause) {
      setProblem(messageOf(cause, "That did not save. Try again."));
    } finally {
      setBusy(false);
    }
  }
  async function publish() {
    setBusy(true);
    setProblem(null);
    try {
      await onPublish();
    } catch (cause) {
      setProblem(messageOf(cause, "The note was not published. Try again."));
    } finally {
      setBusy(false);
    }
  }
  const action = "min-h-11 pr-4 text-sm underline underline-offset-4";
  return (
    <li className="py-3 text-[0.9375rem]">
      <p className={`text-sm ${soft}`}>
        {note.kind === "observation" ? "Observation" : "Note"} by {note.author_name},{" "}
        {new Date(note.created_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
      </p>
      {draft === null ? (
        <p className="mt-1 leading-6 whitespace-pre-wrap [overflow-wrap:anywhere]">{note.body}</p>
      ) : (
        <textarea
          aria-label="Edit note"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          rows={3}
          className={`mt-2 block w-full rounded-control border px-3 py-2 text-base leading-6 ${field}`}
        />
      )}
      {note.status === "source_withdrawn" ? (
        <p className={`mt-1 text-sm ${soft}`}>The signer has withdrawn the line this was written about.</p>
      ) : null}
      {mine ? (
        <div className="flex flex-wrap">
          {draft === null ? (
            <>
              {published ? (
                <span className={`inline-flex min-h-11 items-center pr-4 text-sm ${soft}`}>Published to patient</span>
              ) : note.status === "active" ? (
                <button type="button" className={action} disabled={busy} onClick={publish}>
                  Publish to patient
                </button>
              ) : null}
              <button type="button" className={action} onClick={() => setDraft(note.body)}>
                Edit<span className="sr-only"> note</span>
              </button>
              <button type="button" className={action} disabled={busy} onClick={() => send("DELETE")}>
                Delete<span className="sr-only"> note</span>
              </button>
            </>
          ) : (
            <>
              <button type="button" className={action} disabled={busy || !draft.trim()} onClick={() => send("PATCH")}>
                Save changes
              </button>
              <button type="button" className={action} onClick={() => setDraft(null)}>
                Cancel
              </button>
            </>
          )}
        </div>
      ) : null}
      {problem ? (
        <p role="alert" className="text-sm">
          {problem}
        </p>
      ) : null}
    </li>
  );
}
