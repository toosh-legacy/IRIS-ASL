"use client";

import { ArrowLeft } from "@phosphor-icons/react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { LoadError, PageShell, Skeleton, inputClass } from "@/components/insights/page-shell";
import { useApi } from "@/components/insights/use-api";
import { Button, buttonClass } from "@/components/ui/button";
import type { ClientRef, Evidence, Graph, SessionSummary, User } from "@/lib/types";
import { EvidenceExplorer } from "./evidence-explorer";
import { FeelingsByDate } from "./feelings-by-date";
import { formatDate } from "./format";
import { SourceDrawer } from "./source-drawer";

export function GraphView({ clientId }: { clientId: string }) {
  return (
    <PageShell title="EvidenceChain">
      {(identity) =>
        identity.user.role === "therapist" ? (
          <GraphBody clientId={clientId} />
        ) : (
          <div className="max-w-prose space-y-4">
            <h1 className="text-3xl font-semibold">This page is for the therapist</h1>
            <p className="text-ink-2">
              It arranges your approved lines by topic and date. You can see, correct or delete every one of them.
            </p>
            <Link href="/history" className={buttonClass("solid")}>
              See your approved lines
            </Link>
          </div>
        )
      }
    </PageShell>
  );
}

function GraphBody({ clientId }: { clientId: string }) {
  const [topic, setTopic] = useState("");
  const [session, setSession] = useState(useSearchParams().get("session") ?? "");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [version, setVersion] = useState(0);
  const [source, setSource] = useState<Evidence | null>(null);
  const [open, setOpen] = useState(false);

  const query = new URLSearchParams();
  if (topic) query.set("topic", topic);
  if (session) query.set("session_id", session);
  if (from) query.set("from", from);
  if (to) query.set("to", to);
  const suffix = query.size ? `?${query}` : "";

  const me = useApi<{ user: User; clients: ClientRef[] }>("/me");
  const sessions = useApi<{ sessions: SessionSummary[] }>(`/clients/${clientId}/sessions?limit=50`);
  const graph = useApi<Graph>(`/clients/${clientId}/graph${suffix}`, version, true);
  const name = me.data?.clients.find((client) => client.id === clientId)?.display_name;
  const topics = [...new Set(sessions.data?.sessions.flatMap((item) => item.topics))].sort();
  const reversed = Boolean(from && to && from > to);
  const clear = () => {
    setTopic("");
    setSession("");
    setFrom("");
    setTo("");
  };

  const label = "grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1 text-[0.9375rem] font-medium";
  return (
    <div className="space-y-16">
      <div>
        <Link
          href={`/portal/patients/${clientId}?tab=connections`}
          className="-ml-1 inline-flex min-h-11 items-center gap-2 text-[0.9375rem] underline-offset-4 hover:underline"
        >
          <ArrowLeft aria-hidden size={18} />
          Back to {name ?? "the patient"}
        </Link>
        <h1 className="mt-1 text-3xl font-semibold">EvidenceChain{name ? ` for ${name}` : ""}</h1>
        <p className="mt-3 max-w-prose text-ink-2">
          Approved lines, linked by what they are about. Lines show shared topics and dates, never cause. Open any shape
          or line to read its source.
        </p>

        <form
          aria-label="Filter the evidence"
          onSubmit={(event) => event.preventDefault()}
          className="mt-8 mb-6 grid grid-cols-2 items-end gap-4 lg:grid-cols-[1.4fr_1.4fr_1fr_1fr_auto]"
        >
          <label className={`${label} col-span-2 sm:col-span-1`}>
            Topic
            <select
              className={`${inputClass} font-normal`}
              value={topic}
              onChange={(event) => setTopic(event.target.value)}
            >
              <option value="">All topics</option>
              {topics.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
          <label className={`${label} col-span-2 sm:col-span-1`}>
            Session
            <select
              className={`${inputClass} font-normal`}
              value={session}
              onChange={(event) => setSession(event.target.value)}
            >
              <option value="">All sessions</option>
              {sessions.data?.sessions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}, {formatDate(item.started_at)}
                </option>
              ))}
            </select>
          </label>
          <label className={`${label} max-[24rem]:col-span-2`}>
            From
            <input
              type="date"
              max={to || undefined}
              className={`${inputClass} font-normal`}
              value={from}
              onChange={(event) => setFrom(event.target.value)}
            />
          </label>
          <label className={`${label} max-[24rem]:col-span-2`}>
            To
            <input
              type="date"
              min={from || undefined}
              className={`${inputClass} font-normal`}
              value={to}
              onChange={(event) => setTo(event.target.value)}
            />
          </label>
          <Button
            variant="ghost"
            onClick={clear}
            disabled={!suffix}
            className="col-span-2 justify-self-start lg:col-span-1"
          >
            Clear filters
          </Button>
        </form>
        {reversed ? (
          <p role="alert" className="mb-4">
            The From date is after the To date. Change one of them.
          </p>
        ) : null}

        <div
          aria-busy={graph.refreshing}
          className={graph.refreshing ? "opacity-60 transition-opacity duration-150" : ""}
        >
          {graph.loading ? (
            <Skeleton label="Loading the evidence" />
          ) : graph.error ? (
            <LoadError error={graph.error} what="The evidence" onRetry={graph.reload} />
          ) : graph.data && Object.keys(graph.data.evidence).length ? (
            <EvidenceExplorer graph={graph.data} onChanged={() => setVersion((n) => n + 1)} />
          ) : (
            <div className="max-w-prose border-t border-paper-line py-8">
              <p className="font-semibold">
                {suffix ? "No approved lines match these filters" : "No approved lines yet"}
              </p>
              <p className="mt-1 text-ink-2">
                {suffix
                  ? "Widen the dates, or choose all topics and sessions."
                  : "A line joins the graph after the signer confirms it and allows it to be saved."}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* A missing client is already explained above. */}
      {graph.error?.status === 404 ? null : (
        <FeelingsByDate
          clientId={clientId}
          topic={topic}
          version={version}
          onOpen={(evidence) => {
            setSource(evidence);
            setOpen(true);
          }}
        />
      )}
      <SourceDrawer tone="light" evidence={source} open={open} onOpenChange={setOpen} />
    </div>
  );
}
