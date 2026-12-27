"use client";

import { CaretRight } from "@phosphor-icons/react";
import Link from "next/link";
import { useState } from "react";
import { LoadError, PageShell, Skeleton } from "@/components/insights/page-shell";
import { useApi } from "@/components/insights/use-api";
import { buttonClass } from "@/components/ui/button";
import type { ClientRef, Me, Meeting } from "@/lib/types";
import { Calendar } from "./calendar";
import { AddPatient } from "./invite";
import { isAhead } from "./model";
import { moodOf } from "./moods";
import { useMeetings } from "./use-meetings";
import { TherapistOnly } from "./therapist-only";
import { dayName } from "./when";

export function PatientsPage() {
  return <PageShell title="People">{({ user }) => (user.role === "therapist" ? <People /> : <TherapistOnly />)}</PageShell>;
}

/** Choose somebody: their days light up on the calendar, and what matters about them opens beside it. */
function People() {
  const calendar = useMeetings();
  const me = useApi<Me>("/me");
  const [picked, setPicked] = useState<string | null>(null);
  const meetings = calendar.data?.meetings ?? [];
  const clients = me.data?.clients ?? [];
  const of = (id: string) => meetings.filter((meeting) => meeting.client.id === id);
  return (
    <Calendar
      role="therapist"
      calendar={calendar}
      clients={me.data?.clients}
      highlight={picked}
      top={
        <div>
          <h1 className="text-2xl font-semibold">People</h1>
          <p className="mt-1 text-[0.9375rem] text-ink-2">Choose someone to light up their days on the calendar.</p>
          {me.error && !me.data ? (
            <div className="mt-4">
              <LoadError error={me.error} what="Your patients" onRetry={me.reload} />
            </div>
          ) : me.loading ? (
            <Skeleton rows={2} label="Loading your patients" />
          ) : clients.length ? (
            <ul className="mt-3 divide-y divide-paper-line border-y border-paper-line">
              {clients.map((client) => (
                <PersonRow
                  key={client.id}
                  client={client}
                  waiting={me.data?.waiting.includes(client.id) ?? false}
                  meetings={of(client.id)}
                  open={picked === client.id}
                  onToggle={() => setPicked(picked === client.id ? null : client.id)}
                />
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-ink-2">
              Nobody here yet. Add a patient to plan a meeting and send them a link to sign in with.
            </p>
          )}
          {me.data ? <AddPatient onAdded={me.reload} /> : null}
        </div>
      }
    />
  );
}

/** The last few check-ins as a small line. The word beside it says the latest one. */
function CheckInTrail({ ratings }: { ratings: number[] }) {
  const at = (index: number) => 4 + (index * 88) / Math.max(ratings.length - 1, 1);
  const y = (rating: number) => 34 - rating * 6;
  if (ratings.length < 2) return <span className="max-sm:hidden" />;
  return (
    <svg aria-hidden viewBox="0 0 96 32" className="h-8 w-24 text-mint-deep max-sm:hidden forced-colors:text-[CanvasText]">
      <polyline
        points={ratings.map((rating, index) => `${at(index)},${y(rating)}`).join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <circle cx={at(ratings.length - 1)} cy={y(ratings.at(-1)!)} r="3.5" fill="currentColor" />
    </svg>
  );
}

function PersonRow({
  client,
  waiting,
  meetings,
  open,
  onToggle,
}: {
  client: ClientRef;
  waiting: boolean;
  meetings: Meeting[];
  open: boolean;
  onToggle: () => void;
}) {
  const ahead = meetings.filter(isAhead);
  const past = meetings.filter((meeting) => meeting.status === "ended").toReversed();
  const ratings = meetings.flatMap((meeting) => meeting.checkin ?? []).slice(-6);
  const mood = moodOf(ratings.at(-1) ?? null);
  const id = `person-${client.id}`;
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        className={`flex min-h-14 w-full items-center gap-3 px-2 py-2 text-left transition-colors duration-150 ${open ? "bg-mint/30" : "hover:bg-paper-2"}`}
      >
        <span className="min-w-0 flex-1">
          <span className="block font-semibold [overflow-wrap:anywhere]">{client.display_name}</span>
          <span className="block text-sm text-ink-2">
            {waiting
              ? "Not signed up yet"
              : ahead[0]
                ? `Next ${dayName(ahead[0].starts_at)}`
                : past[0]
                  ? `Last met ${dayName(past[0].starts_at)}`
                  : "No meetings yet"}
          </span>
        </span>
        {mood ? (
          <span className="flex shrink-0 items-center gap-1.5 text-sm">
            <mood.Icon aria-hidden size={22} weight={mood.weight} />
            <span className="sr-only">Last check-in: </span>
            {mood.word}
          </span>
        ) : null}
        <CaretRight aria-hidden size={16} className={`shrink-0 transition-transform duration-150 ${open ? "rotate-90" : ""}`} />
      </button>
      <div id={id} hidden={!open} className="space-y-3 px-2 pt-2 pb-4 text-[0.9375rem]">
        <div className="flex items-center justify-between gap-3">
          <p className="text-ink-2">
            {past.length} past {past.length === 1 ? "meeting" : "meetings"}, {ahead.length} coming up
          </p>
          <CheckInTrail ratings={ratings} />
        </div>
        {ahead.length ? <Dates title="Coming up" meetings={ahead.slice(0, 3)} /> : null}
        {past.length ? <Dates title="Latest" meetings={past.slice(0, 3)} linked /> : null}
        <Link href={`/portal/patients/${client.id}`} className={`${buttonClass("solid")} w-full`}>
          Open full history
          <span className="sr-only"> of {client.display_name}</span>
        </Link>
      </div>
    </li>
  );
}

function Dates({ title, meetings, linked = false }: { title: string; meetings: Meeting[]; linked?: boolean }) {
  return (
    <div>
      <h2 className="font-semibold">{title}</h2>
      <ul>
        {meetings.map((meeting) => (
          <li key={meeting.id} className="flex flex-wrap items-center justify-between gap-x-3">
            <span>{meeting.title}</span>
            {linked && meeting.session_id ? (
              <Link href={`/review/${meeting.session_id}`} className="inline-flex min-h-9 items-center text-mint-deep underline underline-offset-4">
                {dayName(meeting.starts_at)}
                <span className="sr-only">, open {meeting.title}</span>
              </Link>
            ) : (
              <span className="inline-flex min-h-9 items-center text-ink-2">{dayName(meeting.starts_at)}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
