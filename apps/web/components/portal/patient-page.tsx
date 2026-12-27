"use client";

import { ArrowLeft, ArrowRight, NotePencil } from "@phosphor-icons/react";
import * as Tabs from "@radix-ui/react-tabs";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { formatDate } from "@/components/evidence/format";
import { LoadError, PageShell, Skeleton } from "@/components/insights/page-shell";
import { useApi } from "@/components/insights/use-api";
import { Button, buttonClass } from "@/components/ui/button";
import { StoryGraph } from "@/components/story/story-graph";
import type { Evidence, Me, Meeting, Moment, PatientRecord, SessionSummary, Story, Threads } from "@/lib/types";
import { Assistant } from "./assistant";
import { Calendar } from "./calendar";
import { Connections } from "./connections";
import { FeelingLinks } from "./feeling-links";
import { RecordCard } from "./record-card";
import { RecordForm } from "./record-form";
import { InvitePatient } from "./invite";
import { JoinButton } from "./join-button";
import { kindsOf, nextMeeting } from "./model";
import { TherapistOnly } from "./therapist-only";
import { useMeetings } from "./use-meetings";

const TABS = [
  ["overview", "Overview"],
  ["calendar", "Calendar"],
  ["transcripts", "Transcripts"],
  ["published", "Published records"],
  ["personal", "Personal records"],
  ["connections", "Connections"],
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
  const kinds = kindsOf(threads.data);
  const meetings = calendar.data?.meetings ?? [];
  const next = nextMeeting(meetings);
  const all = records.data?.records ?? [];
  const lines = evidence.data?.evidence ?? [];
  const problem = me.error ?? records.error ?? evidence.error ?? threads.error ?? story.error;
  const changed = () => {
    records.reload();
    calendar.reload();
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
          <h1 className="text-3xl font-semibold [overflow-wrap:anywhere]">{client.display_name}</h1>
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
                }}
              />
            </div>
          ) : null}
          <Tabs.Content value="overview" className="space-y-12 pt-8">
            <section aria-labelledby="patterns-title">
              <h2 id="patterns-title" className="mb-4 text-xl font-semibold">
                How it has been going
              </h2>
              {evidence.loading || calendar.loading || story.loading ? (
                <Skeleton label="Loading the story" />
              ) : story.data ? (
                <StoryGraph clientId={clientId} name={name} story={story.data} evidence={lines} meetings={meetings} onChanged={story.reload} />
              ) : null}
            </section>
            {threads.data?.links.length ? (
              <section aria-labelledby="latest-title">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4">
                  <h2 id="latest-title" className="text-xl font-semibold">
                    Latest links between meetings
                  </h2>
                  <Link href={`/portal/patients/${clientId}?tab=connections`} scroll={false} className={`${buttonClass("ghost")} max-sm:-ml-4 sm:-mr-4`}>
                    See all {threads.data.links.length}
                    <span className="sr-only"> links</span>
                    <ArrowRight aria-hidden size={18} />
                  </Link>
                </div>
                <FeelingLinks threads={threads.data} evidence={lines} kinds={kinds} limit={2} onDismissed={threads.reload} />
              </section>
            ) : null}
          </Tabs.Content>
          <Tabs.Content value="calendar" className="pt-8">
            <Calendar role="therapist" calendar={calendar} clients={[client]} clientId={clientId} />
          </Tabs.Content>
          <Tabs.Content value="connections" className="space-y-12 pt-8">
            <section aria-labelledby="links-title">
              <h2 id="links-title" className="text-xl font-semibold">
                Feelings linked between meetings
              </h2>
              <p className="mt-1 mb-4 max-w-prose text-ink-2">
                Each pair is about the same matter, on two dates. SignMind suggests them from the words alone, and never says why
                a feeling changed.
              </p>
              {evidence.loading || threads.loading ? (
                <Skeleton label="Loading links" />
              ) : threads.data ? (
                <FeelingLinks threads={threads.data} evidence={lines} kinds={kinds} onDismissed={threads.reload} />
              ) : null}
            </section>
            <section aria-labelledby="connections-title">
              <h2 id="connections-title" className="mb-4 text-xl font-semibold">
                Records, topics and feelings
              </h2>
              {evidence.loading || records.loading || threads.loading ? (
                <Skeleton label="Loading connections" />
              ) : (
                <Connections records={all} evidence={lines} kinds={kinds} />
              )}
              <Link href={`/graph/${clientId}`} className={`${buttonClass("quiet")} mt-4`}>
                Open every line in EvidenceChain
              </Link>
            </section>
          </Tabs.Content>
          {(["published", "personal"] as const).map((kind) => (
            <Tabs.Content key={kind} value={kind} className="pt-8">
              <Records
                clientId={clientId}
                name={name}
                published={kind === "published"}
                records={all.filter((record) => Boolean(record.published_at) === (kind === "published"))}
                loading={records.loading}
                meetings={meetings}
                onChanged={changed}
              />
            </Tabs.Content>
          ))}
          <Tabs.Content value="transcripts" className="space-y-10 pt-8">
            <Assistant client={client} />
            <Transcripts clientId={clientId} moments={momentsBySession(story.data, lines)} />
          </Tabs.Content>
        </Tabs.Root>
    </div>
  );
}

function Records({
  clientId,
  name,
  published,
  records,
  loading,
  meetings,
  onChanged,
}: {
  clientId: string;
  name: string;
  published: boolean;
  records: PatientRecord[];
  loading: boolean;
  meetings: Meeting[];
  onChanged: () => void;
}) {
  const [writing, setWriting] = useState(false);
  const [saved, setSaved] = useState("");
  return (
    <section aria-labelledby={published ? "published-title" : "personal-title"}>
      <h2 id={published ? "published-title" : "personal-title"} className="sr-only">
        {published ? "Published records" : "Personal records"}
      </h2>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-prose text-ink-2">
          {published ? `${name} can read these.` : `Your own working notes. Only you can read these until you publish one.`}
        </p>
        {writing ? null : (
          <Button variant="solid" onClick={() => setWriting(true)}>
            <NotePencil aria-hidden size={18} />
            Write a record
          </Button>
        )}
      </div>
      {writing ? (
        <div className="mt-4">
          <RecordForm
            clientId={clientId}
            meetings={meetings}
            onClose={() => setWriting(false)}
            onSaved={(record) => {
              setWriting(false);
              setSaved(record.published_at ? `Published. ${name} can read it now.` : "Saved under Personal records.");
              onChanged();
            }}
          />
        </div>
      ) : null}
      <p role="status" className="mt-2 text-[0.9375rem] empty:hidden">
        {saved}
      </p>
      {loading ? (
        <Skeleton label="Loading records" />
      ) : records.length ? (
        <ul className="mt-4 divide-y divide-paper-line border-t border-paper-line">
          {records.map((record) => (
            <li key={record.id} className="py-6">
              <RecordCard record={record} onChanged={onChanged} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 border-t border-paper-line py-6 text-ink-2">
          {published ? "Nothing is published yet." : "No personal records yet."}
        </p>
      )}
    </section>
  );
}

/** What each meeting is remembered by. */
function momentsBySession(story: Story | null, lines: Evidence[]) {
  const session = new Map(lines.map((line) => [line.utterance_id, line.session_id]));
  return Map.groupBy(story?.moments ?? [], (moment) => session.get(moment.utterance_id));
}

function Transcripts({ clientId, moments }: { clientId: string; moments: Map<string | undefined, Moment[]> }) {
  const { data, error, loading, reload } = useApi<{ sessions: SessionSummary[] }>(`/clients/${clientId}/sessions?limit=50`);
  return (
    <section aria-labelledby="transcripts-title">
      <h2 id="transcripts-title" className="text-xl font-semibold">
        Transcripts
      </h2>
      <p className="mt-1 max-w-prose text-ink-2">Only lines the patient approved are kept.</p>
      {loading ? (
        <Skeleton label="Loading transcripts" />
      ) : error && !data ? (
        <LoadError error={error} what="The transcripts" onRetry={reload} />
      ) : (
        <ul className="mt-4 divide-y divide-paper-line border-y border-paper-line">
          {data?.sessions.map((session) => (
            <li key={session.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-4">
              <div className="min-w-0">
                <h3 className="font-semibold [overflow-wrap:anywhere]">
                  {session.label}
                  {moments.has(session.id) ? `: ${moments.get(session.id)!.map((moment) => moment.title).join("; ")}` : ""}
                </h3>
                <p className="text-[0.9375rem] text-ink-2">
                  {formatDate(session.started_at)}, {session.approved_count}{" "}
                  {session.approved_count === 1 ? "approved line" : "approved lines"}
                  {session.topics.length ? `, ${session.topics.join(", ").toLowerCase()}` : ""}
                </p>
              </div>
              <Link href={`/review/${session.id}`} className={buttonClass("quiet")}>
                Read<span className="sr-only"> {session.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Link href={`/history?client=${clientId}`} className={`${buttonClass("ghost")} mt-3 -ml-4`}>
        Search by signing
      </Link>
    </section>
  );
}
