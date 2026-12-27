"use client";

import { ClockCounterClockwise } from "@phosphor-icons/react";
import * as Tabs from "@radix-ui/react-tabs";
import { useState } from "react";
import { formatDate } from "@/components/evidence/format";
import { LoadError, PageShell, Skeleton, inputClass } from "@/components/insights/page-shell";
import { useApi } from "@/components/insights/use-api";
import type { ClientRef, PatientRecord } from "@/lib/types";
import { dayKey, sharedGroups, type SharedGroup } from "./model";
import { RecordCard } from "./record-card";
import { TherapistHint } from "./shared-hint";
import { useFresh, useMeetings } from "./use-meetings";

export function SharedPage() {
  return <PageShell title="Shared with you">{({ user }) => (user.role === "client" ? <Shared /> : <TherapistHint />)}</PageShell>;
}

const titleOf = (group: SharedGroup) => group.meeting ?? `Shared on ${formatDate(group.at)}`;
const detailOf = (group: SharedGroup) => (group.meeting ? formatDate(group.at) : "Not part of a meeting");
const countOf = (group: SharedGroup) => `${group.records.length} ${group.records.length === 1 ? "item" : "items"}`;

function Shared() {
  const calendar = useMeetings();
  const me = useApi<{ clients: ClientRef[] }>("/me");
  const client = me.data?.clients[0];
  const all = useFresh<{ records: PatientRecord[] }>(client ? `/clients/${client.id}/records` : null);
  const [picked, setPicked] = useState<string | null>(null);
  const records = all.data?.records ?? [];
  const groups = sharedGroups(records, calendar.data?.meetings ?? []);
  const group = groups.find(({ id }) => id === picked) ?? groups[0];
  const problem = me.data ? all.error : me.error;

  const tab =
    "inline-flex min-h-10 items-center gap-2 rounded-[6px] px-3 text-[0.9375rem] font-medium hover:bg-white/60 data-[state=active]:bg-white data-[state=active]:shadow-[0_1px_3px_rgb(18_28_34/0.2)]";
  return (
    <Tabs.Root defaultValue="meetings">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h1 className="text-3xl font-semibold">Shared with you</h1>
        <Tabs.List aria-label="How to look through it" className="flex rounded-control bg-paper-2 p-1">
          <Tabs.Trigger value="meetings" className={tab}>
            By meeting
          </Tabs.Trigger>
          <Tabs.Trigger value="history" className={tab}>
            <ClockCounterClockwise aria-hidden size={18} />
            History
          </Tabs.Trigger>
        </Tabs.List>
      </div>
      <p className="mt-1 text-ink-2">Notes, plans and prescriptions your therapist chose to share.</p>
      {problem && !all.data ? (
        <div className="mt-6">
          <LoadError error={problem} what="Your records" onRetry={me.data ? all.reload : me.reload} />
        </div>
      ) : !all.data || calendar.loading ? (
        <Skeleton label="Loading what was shared" />
      ) : !group ? (
        <p className="mt-6 max-w-prose">Nothing yet. It appears here as soon as your therapist shares something.</p>
      ) : (
        <>
          <Tabs.Content value="meetings" className="mt-6 grid grid-cols-[minmax(0,1fr)] items-start gap-x-10 gap-y-6 md:grid-cols-[17rem_minmax(0,1fr)]">
            {/* A long list would push the notes off a phone, so there it is a menu. */}
            <label className="grid gap-1.5 font-medium md:hidden">
              Meeting or date
              <select value={group.id} onChange={(event) => setPicked(event.target.value)} className={`${inputClass} font-normal`}>
                {groups.map((one) => (
                  <option key={one.id} value={one.id}>
                    {titleOf(one)}, {one.meeting ? detailOf(one) : countOf(one)}
                  </option>
                ))}
              </select>
            </label>
            <ul aria-label="Meetings and dates" className="space-y-1 max-md:hidden">
              {groups.map((one) => (
                <li key={one.id}>
                  <button
                    type="button"
                    aria-pressed={one === group}
                    onClick={() => setPicked(one.id)}
                    className={`w-full rounded-control px-3 py-2.5 text-left transition-colors duration-150 ${
                      one === group ? "bg-mint/35" : "hover:bg-paper-2"
                    }`}
                  >
                    <span className="block font-semibold [overflow-wrap:anywhere]">{titleOf(one)}</span>
                    <span className="block text-[0.9375rem] text-ink-2">
                      {detailOf(one)}, {countOf(one)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <section aria-labelledby="group-title" className="min-w-0">
              <h2 id="group-title" aria-live="polite" className="text-xl font-semibold">
                {titleOf(group)}
              </h2>
              <p className="text-ink-2">{detailOf(group)}</p>
              <Records records={group.records} />
            </section>
          </Tabs.Content>
          <Tabs.Content value="history" className="mt-6 max-w-3xl space-y-8">
            {[...new Set(records.map((record) => dayKey(record.published_at ?? record.created_at)))].map((day) => (
              <section key={day} aria-labelledby={`shared-${day}`}>
                <h2 id={`shared-${day}`} className="text-lg font-semibold">
                  {formatDate(`${day}T12:00`)}
                </h2>
                <Records records={records.filter((record) => dayKey(record.published_at ?? record.created_at) === day)} />
              </section>
            ))}
          </Tabs.Content>
        </>
      )}
    </Tabs.Root>
  );
}

function Records({ records }: { records: PatientRecord[] }) {
  return (
    <ul className="mt-3 divide-y divide-paper-line border-t border-paper-line">
      {records.map((record) => (
        <li key={record.id} className="py-5">
          <RecordCard record={record} />
        </li>
      ))}
    </ul>
  );
}
