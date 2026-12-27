"use client";

import { CaretRight } from "@phosphor-icons/react";
import Link from "next/link";
import { LoadError, PageShell, Skeleton } from "@/components/insights/page-shell";
import { useApi } from "@/components/insights/use-api";
import type { ClientRef, Me, Meeting } from "@/lib/types";
import { AddPatient } from "./invite";
import { isAhead } from "./model";
import { moodOf } from "./moods";
import { TherapistOnly } from "./therapist-only";
import { useMeetings } from "./use-meetings";
import { dayName } from "./when";

export function PatientsPage() {
  return <PageShell title="People">{({ user }) => (user.role === "therapist" ? <People /> : <TherapistOnly />)}</PageShell>;
}

const COLUMNS = "md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.3fr)_1.25rem]";

/** Everybody on one page: who, when next, when last, and how they said they were. A row opens the person. */
function People() {
  const calendar = useMeetings();
  const me = useApi<Me>("/me");
  const meetings = calendar.data?.meetings ?? [];
  const clients = me.data?.clients ?? [];
  return (
    <div>
      <h1 className="text-3xl font-semibold">People</h1>
      {me.error && !me.data ? (
        <div className="mt-6">
          <LoadError error={me.error} what="Your patients" onRetry={me.reload} />
        </div>
      ) : me.loading || calendar.loading ? (
        <Skeleton label="Loading your patients" />
      ) : clients.length ? (
        <div className="mt-6 overflow-hidden rounded-panel border border-paper-line bg-white">
          <div aria-hidden className={`hidden gap-6 border-b border-paper-line px-6 py-3 text-[0.9375rem] text-ink-2 md:grid ${COLUMNS}`}>
            <span>Name</span>
            <span>Next visit</span>
            <span>Last visit</span>
            <span>How they said they were</span>
          </div>
          <ul className="divide-y divide-paper-line">
            {clients.map((client) => (
              <PersonRow
                key={client.id}
                client={client}
                waiting={me.data?.waiting.includes(client.id) ?? false}
                meetings={meetings.filter((meeting) => meeting.client.id === client.id)}
              />
            ))}
          </ul>
        </div>
      ) : (
        <p className="mt-6 max-w-prose text-ink-2">Nobody here yet. Add a patient to plan a meeting and send them a link to sign in with.</p>
      )}
      {me.data ? <AddPatient onAdded={me.reload} /> : null}
    </div>
  );
}

function PersonRow({ client, waiting, meetings }: { client: ClientRef; waiting: boolean; meetings: Meeting[] }) {
  const next = meetings.find(isAhead);
  const past = meetings.filter((meeting) => meeting.status === "ended");
  const ratings = meetings.flatMap((meeting) => meeting.checkin ?? []).slice(-8);
  const mood = moodOf(ratings.at(-1) ?? null);
  return (
    <li>
      <Link
        href={`/portal/patients/${client.id}`}
        className={`grid items-center gap-x-6 gap-y-0.5 px-4 py-4 -outline-offset-2 transition-colors duration-150 hover:bg-mint/15 md:min-h-20 md:px-6 ${COLUMNS}`}
      >
        <span className="min-w-0">
          <span className="block text-lg font-semibold [overflow-wrap:anywhere]">{client.display_name}</span>
          <span className="block text-[0.9375rem] text-ink-2">
            {waiting ? "Not signed up yet" : `${past.length} ${past.length === 1 ? "visit" : "visits"}`}
          </span>
        </span>
        <Fact label="Next visit">{next ? dayName(next.starts_at) : "None planned"}</Fact>
        <Fact label="Last visit">{past.length ? dayName(past.at(-1)!.starts_at) : "None yet"}</Fact>
        <span className="flex items-center gap-4">
          {mood ? (
            <>
              <CheckInTrail ratings={ratings} />
              <span className="flex items-center gap-1.5">
                <span className="text-ink-2 md:sr-only">Last check-in: </span>
                <mood.Icon aria-hidden size={22} weight={mood.weight} />
                {mood.word}
              </span>
            </>
          ) : (
            <span className="text-ink-2">No check-in yet</span>
          )}
        </span>
        <CaretRight aria-hidden size={18} className="max-md:hidden" />
      </Link>
    </li>
  );
}

const Fact = ({ label, children }: { label: string; children: string }) => (
  <span>
    <span className="text-ink-2 md:sr-only">{label}: </span>
    {children}
  </span>
);

/** The last few check-ins as a small line. The word beside it says the latest one. */
function CheckInTrail({ ratings }: { ratings: number[] }) {
  if (ratings.length < 2) return null;
  const x = (index: number) => 4 + (index * 88) / (ratings.length - 1);
  const y = (rating: number) => 34 - rating * 6;
  return (
    <svg aria-hidden viewBox="0 0 96 32" className="h-8 w-24 shrink-0 text-mint-deep max-md:hidden forced-colors:text-[CanvasText]">
      <polyline
        points={ratings.map((rating, index) => `${x(index)},${y(rating)}`).join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <circle cx={x(ratings.length - 1)} cy={y(ratings.at(-1)!)} r="4" fill="currentColor" />
    </svg>
  );
}
