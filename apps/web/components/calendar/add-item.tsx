"use client";

import { Plus } from "@phosphor-icons/react";
import { useState } from "react";
import { Selector } from "@/components/story/selector";
import { Button } from "@/components/ui/button";
import type { ClientRef } from "@/lib/types";
import { ReminderForm } from "./reminders";
import { ScheduleForm } from "./schedule-form";

const KINDS = [
  { id: "meeting", label: "Meeting" },
  { id: "reminder", label: "Reminder" },
] as const;

/** The one way to put something on the calendar. Only a therapist can choose what it is. */
export function AddItem({ day, clients, onMeeting, onReminder }: { day: string; clients?: ClientRef[]; onMeeting: () => void; onReminder: () => void }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"meeting" | "reminder">("meeting");
  if (clients && !clients.length) return null;
  if (!open)
    return (
      <Button className="w-full" onClick={() => setOpen(true)}>
        <Plus aria-hidden size={18} />
        {clients ? "Add to calendar" : "Add a reminder"}
      </Button>
    );
  const close = () => setOpen(false);
  const done = (reload: () => void) => () => {
    setOpen(false);
    reload();
  };
  return (
    <div className="space-y-4 rounded-panel border border-paper-line bg-white p-4">
      {clients ? <Selector legend="What to add" options={KINDS} value={kind} onChange={setKind} /> : null}
      {clients && kind === "meeting" ? (
        <ScheduleForm key={day} clients={clients} day={day} onClose={close} onSaved={done(onMeeting)} />
      ) : (
        <ReminderForm key={day} clients={clients} day={day} onClose={close} onSaved={done(onReminder)} />
      )}
    </div>
  );
}
