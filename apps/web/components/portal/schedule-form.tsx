"use client";

import { CalendarPlus } from "@phosphor-icons/react";
import { useState } from "react";
import { inputClass } from "@/components/insights/page-shell";
import { Button } from "@/components/ui/button";
import { RequestError, api } from "@/lib/api";
import type { ClientRef } from "@/lib/types";
import { dayKey } from "./model";

export function ScheduleForm({ clients, day, onSaved }: { clients: ClientRef[]; day: string; onSaved: () => void }) {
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
      await api("/meetings", {
        body: {
          client_id: form.get("client"),
          title: form.get("title"),
          starts_at: new Date(`${form.get("date")}T${form.get("time")}`).toISOString(),
          duration_min: Number(form.get("length")),
        },
      });
      setOpen(false);
      onSaved();
    } catch (cause) {
      setProblem(cause instanceof RequestError ? cause.message : "Check the date and time, then try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!open)
    return (
      <Button className="mt-2 w-full" onClick={() => setOpen(true)}>
        <CalendarPlus aria-hidden size={18} />
        Plan a meeting
      </Button>
    );
  const now = new Date();
  return (
    <form onSubmit={save} aria-label="Plan a meeting" className="mt-2 space-y-4 border-t border-paper-line pt-4">
      <label className={label}>
        Patient
        <select name="client" className={field} autoFocus>
          {clients.map((client) => (
            <option key={client.id} value={client.id}>
              {client.display_name}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>
        Title
        <input name="title" required maxLength={120} defaultValue="Session" className={field} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className={label}>
          Date
          <input name="date" type="date" required min={dayKey(now)} defaultValue={day} className={field} />
        </label>
        <label className={label}>
          Time
          <input name="time" type="time" required defaultValue={day === dayKey(now) ? now.toTimeString().slice(0, 5) : "09:00"} className={field} />
        </label>
      </div>
      <label className={label}>
        Length
        <select name="length" defaultValue="50" className={field}>
          {[15, 25, 50, 80].map((minutes) => (
            <option key={minutes} value={minutes}>
              {minutes} minutes
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="solid" disabled={busy}>
          {busy ? "Saving" : "Add to calendar"}
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Close
        </Button>
      </div>
      <p className="text-[0.9375rem] text-ink-2">The patient sees it right away. Joining opens 15 minutes before.</p>
      {problem ? <p role="alert">{problem}</p> : null}
    </form>
  );
}
