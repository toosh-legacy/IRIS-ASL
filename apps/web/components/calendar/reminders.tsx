"use client";

import { Trash } from "@phosphor-icons/react";
import { useState } from "react";
import { inputClass } from "@/components/ui/page-shell";
import { Button } from "@/components/ui/button";
import { RequestError, api } from "@/lib/api";
import type { ClientRef, Reminder, Role } from "@/lib/types";
import { dayKey } from "@/components/portal/model";
import { dayName, timeOf } from "./when";

/** The patient ticks it off. Whoever set it can take it away. */
export function ReminderRow({ reminder, day, role, onChanged }: { reminder: Reminder; day: string; role: Role; onChanged: () => void }) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function send(method: "PATCH" | "DELETE") {
    setBusy(true);
    setProblem(null);
    try {
      await api(`/reminders/${reminder.id}`, { method, body: method === "PATCH" ? { done: !reminder.done } : undefined });
      onChanged();
    } catch (cause) {
      setProblem(cause instanceof RequestError ? cause.message : "That did not work. Try again.");
    }
    setBusy(false);
  }
  const late = dayKey(reminder.due_at) !== day;
  const patient = role === "client";
  const Box = patient ? "label" : "div";
  const about = patient
    ? reminder.mine
      ? ""
      : `, from ${reminder.set_by}`
    : `, for ${reminder.client.display_name}. ${reminder.done ? "Done" : "Not done yet"}`;
  return (
    <li className="py-1.5">
      <div className="flex items-start gap-1">
        <Box className={`flex min-h-11 min-w-0 flex-1 items-start gap-3 py-2 ${patient ? "cursor-pointer" : ""}`}>
          {patient ? (
          <input
            type="checkbox"
            checked={reminder.done}
            disabled={busy}
            onChange={() => send("PATCH")}
            className="mt-0.5 size-5 shrink-0 accent-mint-deep"
          />
          ) : null}
          <span className="min-w-0">
            <span className={`block font-medium [overflow-wrap:anywhere] ${reminder.done ? "text-ink-2 line-through" : ""}`}>
              {reminder.kind === "check_in" ? "Check-in: " : ""}
              {reminder.title}
            </span>
            <span className={`block text-[0.9375rem] ${late ? "text-amber-deep" : "text-ink-2"}`}>
              {late ? `Since ${dayName(reminder.due_at)}` : timeOf(reminder.due_at)}
              {about}
            </span>
          </span>
        </Box>
        {reminder.mine ? (
        <Button variant="ghost" size="icon" aria-label={`Delete reminder ${reminder.title}`} disabled={busy} onClick={() => send("DELETE")}>
          <Trash aria-hidden size={18} />
        </Button>
        ) : null}
      </div>
      {problem ? (
        <p role="alert" className="text-[0.9375rem]">
          {problem}
        </p>
      ) : null}
    </li>
  );
}

/** With `clients`, a therapist is setting it for one of them. Without, it is the patient's own. */
export function ReminderForm({ day, clients, onClose, onSaved }: { day: string; clients?: ClientRef[]; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const label = "grid gap-1.5 text-[0.9375rem] font-medium";
  const field = `${inputClass} font-normal`;

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setProblem(null);
    try {
      await api("/reminders", {
        body: {
          title: form.get("title"),
          due_at: new Date(`${form.get("date")}T${form.get("time")}`).toISOString(),
          ...(clients ? { client_id: form.get("client"), kind: form.get("kind") } : {}),
        },
      });
      onSaved();
    } catch (cause) {
      setProblem(cause instanceof RequestError ? cause.message : "Check the date and time, then try again.");
    }
    setBusy(false);
  }

  const action = clients ? "Set a reminder for a patient" : "Add a reminder";
  return (
    <form onSubmit={save} aria-label={action} className="space-y-4">
      <label className={label}>
        {clients ? "What should they do?" : "Remind me to"}
        <input name="title" required maxLength={120} autoFocus className={field} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className={label}>
          Date
          <input name="date" type="date" required defaultValue={day} className={field} />
        </label>
        <label className={label}>
          Time
          <input name="time" type="time" required defaultValue="09:00" className={field} />
        </label>
      </div>
      {clients ? (
        <div className="grid grid-cols-2 gap-3">
        <label className={label}>
          Patient
          <select name="client" required defaultValue={clients.length === 1 ? clients[0].id : ""} className={field}>
            {clients.length === 1 ? null : <option value="">Choose</option>}
            {clients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.display_name}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Type
          <select name="kind" defaultValue="reminder" className={field}>
            <option value="reminder">Reminder</option>
            <option value="check_in">Check-in</option>
          </select>
        </label>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="solid" disabled={busy}>
          {busy ? "Saving" : "Save reminder"}
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
      <p className="text-[0.9375rem] text-ink-2">{clients ? "It shows on the patient's calendar. No message is sent." : "It shows on this calendar. No message is sent."}</p>
      {problem ? <p role="alert">{problem}</p> : null}
    </form>
  );
}
