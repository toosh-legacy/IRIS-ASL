"use client";

import { ArrowRight } from "@phosphor-icons/react";
import Link from "next/link";
import { Brief } from "@/components/insights/glance";
import { LoadError, PageShell, Skeleton } from "@/components/ui/page-shell";
import { useApi } from "@/lib/use-api";
import type { ClientRef, Me, PatientRecord, User } from "@/lib/types";
import { Calendar } from "@/components/calendar/calendar";
import { CheckIn } from "./check-in";
import { dayKey, nextMeeting } from "./model";
import { NextCall } from "@/components/calendar/next-call";
import { RECORD_KINDS } from "@/components/records/record-card";
import { useFresh, useMeetings } from "@/components/calendar/use-meetings";
import { dayName } from "@/components/calendar/when";

/** The calendar, with the next call beside it. Everything else has its own page in the menu. */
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
    <div className="min-h-36 rounded-panel bg-paper-2 p-5">
      <Skeleton rows={1} label="Loading your next call" />
    </div>
  );
}

function PatientHome({ user }: { user: User }) {
  const calendar = useMeetings();
  const meetings = calendar.data?.meetings ?? [];
  const next = nextMeeting(meetings);
  const today = next && (next.joinable || dayKey(next.starts_at) === dayKey(new Date()));
  return (
    <Calendar
      role="client"
      calendar={calendar}
      top={
        <div className="space-y-5">
          <h1 className="text-2xl font-semibold">Hello, {user.display_name.split(" ")[0]}</h1>
          {calendar.loading ? <NextCallLoading /> : null}
          {calendar.data ? <NextCall meetings={meetings} role="client" /> : null}
          <LatestShared />
          {today ? <CheckIn key={next.id} meeting={next} onChanged={calendar.reload} /> : null}
        </div>
      }
    />
  );
}

/** One line, so something new is noticed. The page it opens has all of it. */
function LatestShared() {
  const me = useApi<{ clients: ClientRef[] }>("/me");
  const client = me.data?.clients[0];
  const all = useFresh<{ records: PatientRecord[] }>(client ? `/clients/${client.id}/records` : null);
  const latest = all.data?.records[0];
  if (!latest) return null;
  const { Icon } = RECORD_KINDS[latest.kind];
  return (
    <Link
      href="/portal/shared"
      className="flex min-h-14 items-center gap-3 rounded-panel border border-paper-line bg-white px-4 py-2 transition-colors duration-150 hover:bg-paper-2"
    >
      <Icon aria-hidden size={22} className="shrink-0 text-mint-deep" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-ink-2">From your therapist, {dayName(latest.published_at ?? latest.created_at)}</span>
        <span className="block font-medium [overflow-wrap:anywhere]">{latest.title}</span>
      </span>
      <ArrowRight aria-hidden size={18} className="shrink-0" />
    </Link>
  );
}

function TherapistHome({ user }: { user: User }) {
  const calendar = useMeetings();
  const me = useApi<Me>("/me");
  const next = nextMeeting(calendar.data?.meetings ?? []);
  return (
    <Calendar
      role="therapist"
      calendar={calendar}
      clients={me.data?.clients}
      top={
        <div className="space-y-5">
          <h1 className="text-2xl font-semibold">Hello, {user.display_name}</h1>
          {calendar.loading ? <NextCallLoading /> : null}
          {calendar.data ? <NextCall meetings={calendar.data.meetings} role="therapist" /> : null}
          {next ? <Brief key={next.id} client={next.client} without={next.session_id} /> : null}
          {me.error && !me.data ? <LoadError error={me.error} what="Your patients" onRetry={me.reload} /> : null}
        </div>
      }
    />
  );
}
