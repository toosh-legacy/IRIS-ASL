"use client";

import { BellRinging, Trash } from "@phosphor-icons/react";
import { useState } from "react";
import { inputClass } from "@/components/insights/page-shell";
import { Button } from "@/components/ui/button";
import { RequestError, api } from "@/lib/api";
import type { ClientRef, Reminder } from "@/lib/types";
import { dayKey } from "./model";
import { dayName, timeOf } from "./when";

export function ReminderRow({ reminder, day, onChanged }: { reminder: Reminder; day: string; onChanged: () => void }) {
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
  return (
    <li className="py-1.5">
      <div className="flex items-start gap-1">
        <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-start gap-3 py-2">
          <input
            type="checkbox"
            checked={reminder.done}
            disabled={busy}
            onChange={() => send("PATCH")}
            className="mt-0.5 size-5 shrink-0 accent-mint-deep"
          />
          <span className="min-w-0">
            <span className={`block font-medium [overflow-wrap:anywhere] ${reminder.done ? "text-ink-2 line-through" : ""}`}>
              {reminder.title}
            </span>
            <span className={`block text-[0.9375rem] ${late ? "text-amber-deep" : "text-ink-2"}`}>
              {late ? `Since ${dayName(reminder.due_at)}` : timeOf(reminder.due_at)}
              {reminder.client ? `, ${reminder.client.display_name}` : ""}
            </span>
          </span>
        </label>
        <Button variant="ghost" size="icon" aria-label={`Delete reminder ${reminder.title}`} disabled={busy} onClick={() => send("DELETE")}>
          <Trash aria-hidden size={18} />
        </Button>
      </div>
      {problem ? (
        <p role="alert" className="text-[0.9375rem]">
          {problem}
        </p>
      ) : null}
    </li>
  );
}

export function ReminderForm({ day, clients, onSaved }: { day: string; clients?: ClientRef[]; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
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
          client_id: form.get("client") || null,
        },
      });
      setOpen(false);
      onSaved();
    } catch (cause) {
      setProblem(cause instanceof RequestError ? cause.message : "Check the date and time, then try again.");
    }
    setBusy(false);
  }

  if (!open)
    return (
      <Button className="mt-2 w-full" onClick={() => setOpen(true)}>
        <BellRinging aria-hidden size={18} />
        Add a reminder
      </Button>
    );
  return (
    <form onSubmit={save} aria-label="Add a reminder" className="mt-3 space-y-4 border-t border-paper-line pt-4">
      <label className={label}>
        Remind me to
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
      {clients?.length ? (
        <label className={label}>
          About
          <select name="client" defaultValue={clients.length === 1 ? clients[0].id : ""} className={field}>
            <option value="">Nobody in particular</option>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.display_name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="solid" disabled={busy}>
          {busy ? "Saving" : "Save reminder"}
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Close
        </Button>
      </div>
      <p className="text-[0.9375rem] text-ink-2">Only you can see it. It shows on this calendar and sends no message.</p>
      {problem ? <p role="alert">{problem}</p> : null}
    </form>
  );
}
