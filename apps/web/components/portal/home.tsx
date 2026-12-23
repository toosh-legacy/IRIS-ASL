"use client";

import { CaretRight } from "@phosphor-icons/react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { LoadError, PageShell, Skeleton } from "@/components/insights/page-shell";
import { useApi } from "@/components/insights/use-api";
import type { ClientRef, Me, Meeting, PatientRecord, User } from "@/lib/types";
import { Calendar } from "./calendar";
import { AddPatient } from "./invite";
import { CheckIn } from "./check-in";
import { dayKey, isAhead, nextMeeting } from "./model";
import { moodOf } from "./moods";
import { NextCall } from "./next-call";
import { RecordCard } from "./record-card";
import { useFresh, useMeetings } from "./use-meetings";
import { dayName } from "./when";

/** Content on the left, the calendar on the right. On a phone the calendar follows the call. */
export const portalGrid = "grid grid-cols-[minmax(0,1fr)] items-start gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_23rem]";

const FEW = 5;

export function PortalHome() {
  return (
    <PageShell title="Home">
      {({ user }) => (user.role === "client" ? <PatientHome user={user} /> : <TherapistHome user={user} />)}
    </PageShell>
  );
}

/** As tall as the card it becomes, so nothing below jumps when the call arrives. */
function NextCallLoading() {
  return (
    <div className="min-h-68 rounded-panel bg-paper-2 p-6 sm:min-h-48">
      <Skeleton rows={1} label="Loading your next call" />
    </div>
  );
}

function PatientHome({ user }: { user: User }) {
  const calendar = useMeetings();
  const meetings = calendar.data?.meetings ?? [];
  const next = nextMeeting(meetings);
  const me = useApi<{ clients: ClientRef[] }>("/me");
  const client = me.data?.clients[0];
  const all = useFresh<{ records: PatientRecord[] }>(client ? `/clients/${client.id}/records` : null);
  const shared = all.data?.records ?? [];
  const [everything, setEverything] = useState(false);
  // On a phone the calendar comes after these, so a long history must not push it out of reach.
  const visible = everything ? shared : shared.slice(0, FEW);
  const today = next && (next.joinable || dayKey(next.starts_at) === dayKey(new Date()));
  return (
    <div className={portalGrid}>
      <div className="space-y-10">
        <h1 className="text-3xl font-semibold">Hello, {user.display_name.split(" ")[0]}</h1>
        {calendar.loading ? <NextCallLoading /> : null}
        {calendar.data ? <NextCall meetings={meetings} role="client" /> : null}
        {today ? <CheckIn key={next.id} meeting={next} onChanged={calendar.reload} /> : null}
        <section aria-labelledby="shared-title">
          <h2 id="shared-title" className="text-xl font-semibold">
            Shared by your therapist
          </h2>
          {me.error && !me.data ? (
            <LoadError error={me.error} what="Your records" onRetry={me.reload} />
          ) : all.error && !all.data ? (
            <LoadError error={all.error} what="Your records" onRetry={all.reload} />
          ) : !all.data ? (
            <Skeleton rows={2} label="Loading your records" />
          ) : shared.length ? (
            <ul className="mt-4 divide-y divide-paper-line border-t border-paper-line">
              {visible.map((record) => (
                <li key={record.id} className="py-6">
                  <RecordCard record={record} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 max-w-prose text-ink-2">
              Nothing yet. Meeting notes, plans and prescriptions appear here once your therapist publishes them.
            </p>
          )}
          {shared.length > FEW ? (
            <Button aria-expanded={everything} onClick={() => setEverything(!everything)}>
              {everything ? "Show fewer" : `Show all ${shared.length} records`}
            </Button>
          ) : null}
        </section>
      </div>
      <Calendar role="client" calendar={calendar} />
    </div>
  );
}

function TherapistHome({ user }: { user: User }) {
  const calendar = useMeetings();
  const me = useApi<Me>("/me");
  const meetings = calendar.data?.meetings ?? [];
  const clients = me.data?.clients ?? [];
  return (
    <div className={portalGrid}>
      <div className="space-y-10">
        <h1 className="text-3xl font-semibold">Hello, {user.display_name}</h1>
        {calendar.loading ? <NextCallLoading /> : null}
        {calendar.data ? <NextCall meetings={meetings} role="therapist" /> : null}
        <section aria-labelledby="patients-title">
          <h2 id="patients-title" className="text-xl font-semibold">
            Your patients
          </h2>
          {me.error && !me.data ? (
            <LoadError error={me.error} what="Your patients" onRetry={me.reload} />
          ) : me.loading ? (
            <Skeleton rows={2} label="Loading your patients" />
          ) : clients.length ? (
            <ul className="mt-4 divide-y divide-paper-line border-y border-paper-line">
              {clients.map((client) => (
                <PatientRow
                  key={client.id}
                  client={client}
                  waiting={me.data?.waiting.includes(client.id) ?? false}
                  meetings={meetings.filter((meeting) => meeting.client.id === client.id)}
                />
              ))}
            </ul>
          ) : (
            <p className="mt-2 max-w-prose text-ink-2">
              Nobody here yet. Add a patient to plan a meeting and send them a link to sign in with.
            </p>
          )}
          {me.data ? <AddPatient onAdded={me.reload} /> : null}
        </section>
      </div>
      <Calendar role="therapist" calendar={calendar} clients={clients} />
    </div>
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

function PatientRow({ client, waiting, meetings }: { client: ClientRef; waiting: boolean; meetings: Meeting[] }) {
  const last = meetings.findLast((meeting) => meeting.status === "ended");
  const next = meetings.find(isAhead);
  const latest = meetings.findLast((meeting) => meeting.checkin !== null);
  const mood = moodOf(latest?.checkin ?? null);
  const ratings = meetings.flatMap((meeting) => meeting.checkin ?? []).slice(-6);
  return (
    <li>
      <Link
        href={`/portal/patients/${client.id}`}
        className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1 py-5 transition-colors duration-150 hover:bg-paper-2 sm:-mx-4 sm:grid-cols-[minmax(0,1fr)_6rem_8rem_auto] sm:rounded-control sm:px-4"
      >
        <span className="min-w-0">
          <span className="block text-lg font-semibold [overflow-wrap:anywhere]">{client.display_name}</span>
          <span className="block text-[0.9375rem] text-ink-2">
            {[last && `Last met ${dayName(last.starts_at)}`, next && `next ${dayName(next.starts_at)}`]
              .filter(Boolean)
              .join(", ") || "No meetings yet"}
            {waiting ? ", not signed up yet" : ""}
          </span>
        </span>
        <CheckInTrail ratings={ratings} />
        <span className="flex items-center gap-2 text-[0.9375rem] max-sm:col-start-1">
          {mood ? (
            <>
              <mood.Icon aria-hidden size={24} weight={mood.weight} />
              <span>
                <span className="sr-only">Last check-in: </span>
                {mood.word}
              </span>
            </>
          ) : (
            <span className="text-ink-2">No check-in</span>
          )}
        </span>
        <CaretRight aria-hidden size={20} className="max-sm:col-start-2 max-sm:row-span-2 max-sm:row-start-1" />
      </Link>
    </li>
  );
}
