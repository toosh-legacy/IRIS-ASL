"use client";

import { ArrowLeft, CaretRight, NotePencil } from "@phosphor-icons/react";
import * as Tabs from "@radix-ui/react-tabs";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { formatDate } from "@/lib/format";
import { Agreed, GoodTimes, hasAgreed, HistoryGraphs } from "@/components/insights/history";
import { Avatar } from "@/components/insights/glance";
import { LoadError, PageShell, Skeleton } from "@/components/ui/page-shell";
import { useApi } from "@/lib/use-api";
import { Button, buttonClass } from "@/components/ui/button";
import { StoryGraph } from "@/components/story/story-graph";
import type { Evidence, Insights, Me, Meeting, Moment, PatientRecord, SessionSummary, Story, Threads } from "@/lib/types";
import { Assistant } from "./assistant";
import { FeelingLinks } from "./feeling-links";
import { RecordCard } from "@/components/records/record-card";
import { RecordForm } from "@/components/records/record-form";
import { InvitePatient } from "./invite";
import { JoinButton } from "@/components/calendar/join-button";
import { kindsOf, nextMeeting } from "@/components/portal/model";
import { moodOf } from "@/lib/moods";
import { TherapistOnly } from "./therapist-only";
import { useMeetings } from "@/components/calendar/use-meetings";
import { dayName, timeOf } from "@/components/calendar/when";

const TABS = [
  ["overview", "Overview"],
  ["visits", "Visits"],
  ["notes", "Notes"],
] as const;

export function PatientPage({ clientId }: { clientId: string }) {
  return (
    <PageShell title="Patient">
      {({ user }) =>
        user.role === "therapist" ? (
          <Body clientId={clientId} />
        ) : (
          <TherapistOnly />
        )
      }
    </PageShell>
  );
}

function Body({ clientId }: { clientId: string }) {
  const router = useRouter();
  const asked = useSearchParams().get("tab");
  const tab = TABS.find(([id]) => id === asked)?.[0] ?? "overview";
  const me = useApi<Me>("/me");
  const client = me.data?.clients.find((item) => item.id === clientId);
  const calendar = useMeetings(clientId);
  const records = useApi<{ records: PatientRecord[] }>(`/clients/${clientId}/records`);
  const evidence = useApi<{ evidence: Evidence[] }>(`/clients/${clientId}/evidence`);
  const threads = useApi<Threads>(`/clients/${clientId}/threads`);
  const story = useApi<Story>(`/clients/${clientId}/story`);
  const insights = useApi<Insights>(`/clients/${clientId}/insights`);
  const meetings = calendar.data?.meetings ?? [];
  const next = nextMeeting(meetings);
  const met = meetings.filter((meeting) => meeting.status === "ended");
  const mood = moodOf(meetings.findLast((meeting) => meeting.checkin)?.checkin ?? null);
  const all = records.data?.records ?? [];
  const lines = evidence.data?.evidence ?? [];
  const problem = me.error ?? records.error ?? evidence.error ?? threads.error ?? story.error ?? insights.error;
  const changed = () => {
    records.reload();
    calendar.reload();
    insights.reload();
  };

  if (!client)
    return problem || me.data ? (
      <div className="space-y-4">
        <h1 className="text-3xl font-semibold">Patient</h1>
        {problem ? (
          <LoadError error={problem} what="This patient" onRetry={me.reload} />
        ) : (
          <p>This patient could not be found, or is not linked to your account.</p>
        )}
        <Link href="/portal/patients" className={buttonClass("quiet")}>
          Back to your patients
        </Link>
      </div>
    ) : (
      <Skeleton label="Loading the patient" />
    );
  const name = client.display_name.split(" ")[0];

  return (
    <div className="min-w-0">
        <Link href="/portal/patients" className="-ml-1 inline-flex min-h-11 items-center gap-2 text-[0.9375rem] underline-offset-4 hover:underline">
          <ArrowLeft aria-hidden size={18} />
          People
        </Link>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-4">
            <Avatar name={client.display_name} large />
            <div className="min-w-0">
            <h1 className="text-3xl font-semibold [overflow-wrap:anywhere]">{client.display_name}</h1>
            {calendar.data ? (
              <p className="mt-1 text-ink-2">
                {met.length} {met.length === 1 ? "visit" : "visits"}. {next ? `Next: ${dayName(next.starts_at)}, ${timeOf(next.starts_at)}` : "No visit is planned"}
                {mood ? `. Last check-in: ${mood.word.toLowerCase()}` : ""}
              </p>
            ) : null}
            </div>
          </div>
          {next?.joinable ? <JoinButton meeting={next} /> : null}
        </div>
        {me.data?.waiting.includes(client.id) ? <InvitePatient client={client} /> : null}
        <Tabs.Root
          value={tab}
          onValueChange={(value) => router.replace(`/portal/patients/${clientId}?tab=${value}`, { scroll: false })}
          className="mt-5"
        >
          <Tabs.List aria-label={`${name}'s history`} className="flex flex-wrap gap-x-6 border-b border-paper-line">
            {TABS.map(([id, label]) => (
              <Tabs.Trigger
                key={id}
                value={id}
                className="-mb-px min-h-11 border-b-2 border-transparent font-medium text-ink-2 hover:text-ink data-[state=active]:border-mint-deep data-[state=active]:text-ink"
              >
                {label}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
          {problem ? (
            <div className="mt-6">
              <LoadError
                error={problem}
                what="Part of this history"
                onRetry={() => {
                  changed();
                  evidence.reload();
                  threads.reload();
                  story.reload();
                  insights.reload();
                }}
              />
            </div>
          ) : null}
          <Tabs.Content value="overview" className="space-y-12 pt-8">
            {insights.loading ? <Skeleton label="Loading the insights" /> : insights.data?.visits.length ? <StandsOut data={insights.data} /> : null}
            <section aria-labelledby="patterns-title">
              <h2 id="patterns-title" className="mb-4 text-xl font-semibold">
                The whole story
              </h2>
              {evidence.loading || calendar.loading || story.loading ? (
                <Skeleton label="Loading the story" />
              ) : story.data ? (
                <StoryGraph clientId={clientId} name={name} story={story.data} evidence={lines} meetings={meetings} onChanged={() => {
                  story.reload();
                  insights.reload();
                }} />
              ) : null}
            </section>
            {threads.data?.links.length ? (
              <section aria-labelledby="links-title">
                <h2 id="links-title" className="mb-4 text-xl font-semibold">
                  What changed between visits
                </h2>
                <FeelingLinks threads={threads.data} evidence={lines} kinds={kindsOf(threads.data)} onDismissed={threads.reload} />
              </section>
            ) : null}
          </Tabs.Content>
          <Tabs.Content value="visits" className="grid grid-cols-[minmax(0,1fr)] items-start gap-8 pt-8 xl:grid-cols-[minmax(0,1fr)_26rem]">
            <Visits clientId={clientId} moments={momentsBySession(story.data, lines)} />
            <div className="max-xl:order-first xl:sticky xl:top-6">
              <Assistant client={client} />
            </div>
          </Tabs.Content>
          <Tabs.Content value="notes" className="pt-8">
            <Notes clientId={clientId} name={name} records={all} loading={records.loading} meetings={meetings} onChanged={changed} />
          </Tabs.Content>
        </Tabs.Root>
    </div>
  );
}

/** The answers first. The same graphs as in a call, with room for what to pick up beside them. */
function StandsOut({ data }: { data: Insights }) {
  return (
    <section aria-labelledby="stands-title">
      <h2 id="stands-title" className="mb-4 text-xl font-semibold">
        What stands out
      </h2>
      <HistoryGraphs
        data={data}
        linked
        aside={
          <div className="space-y-8">
            {hasAgreed(data) ? (
              <div>
                <h3 className="mb-2 text-lg font-semibold">Agreed last time</h3>
                <Agreed data={data} />
              </div>
            ) : null}
            {data.good_times.length ? (
              <div>
                <h3 className="mb-2 text-lg font-semibold">When it felt good</h3>
                <GoodTimes data={data} linked />
              </div>
            ) : null}
          </div>
        }
      />
    </section>
  );
}

/** Everything written about one person. Each note says who can read it. */
function Notes({
  clientId,
  name,
  records,
  loading,
  meetings,
  onChanged,
}: {
  clientId: string;
  name: string;
  records: PatientRecord[];
  loading: boolean;
  meetings: Meeting[];
  onChanged: () => void;
}) {
  const [writing, setWriting] = useState(false);
  const [saved, setSaved] = useState("");
  return (
    <section aria-label="Notes" className="max-w-4xl">
      {writing ? (
        <RecordForm
          clientId={clientId}
          meetings={meetings}
          onClose={() => setWriting(false)}
          onSaved={(record) => {
            setWriting(false);
            setSaved(record.published_at ? `Saved. ${name} can read it now.` : "Saved. Only you can read it.");
            onChanged();
          }}
        />
      ) : (
        <Button variant="solid" onClick={() => setWriting(true)}>
          <NotePencil aria-hidden size={18} />
          Write a note
        </Button>
      )}
      <p role="status" className="mt-2 text-[0.9375rem] empty:hidden">
        {saved}
      </p>
      {loading ? (
        <Skeleton label="Loading notes" />
      ) : records.length ? (
        <ul className="mt-5 space-y-4">
          {records.map((record) => (
            <li key={record.id} className="rounded-panel border border-paper-line bg-white p-5 sm:p-6">
              <RecordCard record={record} reader={name} onChanged={onChanged} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-5 text-ink-2">Nothing written yet.</p>
      )}
    </section>
  );
}

/** What each meeting is remembered by. */
function momentsBySession(story: Story | null, lines: Evidence[]) {
  const session = new Map(lines.map((line) => [line.utterance_id, line.session_id]));
  return Map.groupBy(story?.moments ?? [], (moment) => session.get(moment.utterance_id));
}

/** Every visit, newest first. A row opens what was said, the summary and the notes. */
function Visits({ clientId, moments }: { clientId: string; moments: Map<string | undefined, Moment[]> }) {
  const { data, error, loading, reload } = useApi<{ sessions: SessionSummary[] }>(`/clients/${clientId}/sessions?limit=50`);
  if (loading) return <Skeleton label="Loading visits" />;
  if (error && !data) return <LoadError error={error} what="The visits" onRetry={reload} />;
  if (!data?.sessions.length) return <p className="text-ink-2">No visits yet.</p>;
  return (
    <ul aria-label="Visits" className="divide-y divide-paper-line overflow-hidden rounded-panel border border-paper-line bg-white">
      {data.sessions.map((session) => (
        <li key={session.id}>
          <Link href={`/review/${session.id}`} className="flex items-center gap-4 px-4 py-4 -outline-offset-2 transition-colors duration-150 hover:bg-mint/15 sm:px-6">
            <span className="min-w-0 flex-1">
              <span className="block text-lg leading-snug font-semibold [overflow-wrap:anywhere]">
                {moments.get(session.id)?.[0].title ?? session.label}
              </span>
              <span className="mt-0.5 block text-[0.9375rem] text-ink-2">
                {[formatDate(session.started_at), ...session.topics].join(", ")}
              </span>
            </span>
            <CaretRight aria-hidden size={18} className="shrink-0" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
