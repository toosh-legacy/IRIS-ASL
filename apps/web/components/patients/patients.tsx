"use client";

import { CaretRight } from "@phosphor-icons/react";
import Link from "next/link";
import { Avatar, Leads, Mark, MiniBars } from "@/components/insights/glance";
import { LoadError, PageShell, Skeleton } from "@/components/ui/page-shell";
import { useApi } from "@/lib/use-api";
import type { ClientRef, Insights, Me, Meeting } from "@/lib/types";
import { AddPatient } from "./invite";
import { isAhead } from "@/components/portal/model";
import { moodOf } from "@/lib/moods";
import { TherapistOnly } from "./therapist-only";
import { useMeetings } from "@/components/calendar/use-meetings";
import { dayName } from "@/components/calendar/when";

export function PatientsPage() {
  return <PageShell title="People">{({ user }) => (user.role === "therapist" ? <People /> : <TherapistOnly />)}</PageShell>;
}

const COLUMNS = "md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,0.9fr)_7rem_minmax(0,1fr)_1.25rem]";

/** Everybody on one page: who, when next, how they said they were, and what stands out. A row opens the person. */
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
            <span>Last check-in</span>
            <span>Feelings said</span>
            <span>Around what</span>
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
          <p aria-hidden className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-paper-line px-6 py-3 text-sm text-ink-2 max-md:hidden">
            <span className="flex items-center gap-1.5">
              <Mark direction={1} /> Pleasant
            </span>
            <span className="flex items-center gap-1.5">
              <Mark direction={-1} /> Unpleasant
            </span>
            <span>One bar for each of the last nine visits. Counted, not rated.</span>
          </p>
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
  const mood = moodOf(meetings.findLast((meeting) => meeting.checkin)?.checkin ?? null);
  // Rows are complete without it, so one that is slow or fails only leaves its picture out.
  const insights = useApi<Insights>(`/clients/${client.id}/insights`).data;
  return (
    <li>
      <Link
        href={`/portal/patients/${client.id}`}
        className={`grid items-center gap-x-6 gap-y-1.5 px-4 py-4 -outline-offset-2 transition-colors duration-150 hover:bg-mint/15 md:min-h-24 md:px-6 ${COLUMNS}`}
      >
        <span className="flex min-w-0 items-center gap-4">
          <Avatar name={client.display_name} />
          <span className="min-w-0">
          <span className="block text-lg font-semibold [overflow-wrap:anywhere]">{client.display_name}</span>
          <span className="block text-[0.9375rem] text-ink-2">
            {waiting ? "Not signed up yet" : `${past.length} ${past.length === 1 ? "visit" : "visits"}`}
          </span>
          </span>
        </span>
        <Fact label="Next visit">{next ? dayName(next.starts_at) : "None planned"}</Fact>
        <span className="flex items-center gap-2">
          <span className="text-ink-2 md:sr-only">Last check-in: </span>
          {mood ? <mood.Icon aria-hidden size={24} weight={mood.weight} className="shrink-0" /> : null}
          {mood?.word ?? "None yet"}
        </span>
        <span className="flex min-h-10 items-center max-md:hidden">
          {insights?.visits.length ? (
            <>
              <MiniBars visits={insights.visits} />
              <span className="sr-only">{insights.progress}</span>
            </>
          ) : null}
        </span>
        <span className="max-md:hidden">{insights?.visits.length ? <Leads themes={insights.themes} /> : null}</span>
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
