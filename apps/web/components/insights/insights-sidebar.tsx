"use client";

import { ArrowSquareOut, ArrowUpRight, Check, Plus } from "@phosphor-icons/react";
import { type ReactNode, useId, useState } from "react";
import { Quote, VerificationStatus } from "@/components/evidence/evidence-detail";
import { KIND_LABEL, feelingHeading, formatClock, formatDate, timeLabel } from "@/components/evidence/format";
import { buttonClass } from "@/components/ui/button";
import { hasScope } from "@/components/consent/scopes";
import { RequestError, api } from "@/lib/api";
import type { ContextItem, Graph, RelatedRecord, Retrieval, SessionState, Transcript, UtteranceContext } from "@/lib/types";
import { EvidenceChainPreview } from "./evidence-chain-preview";
import { type Insight, type StatedFeeling, currentInsight, earlierFeeling } from "./insight-model";
import { LiveReading } from "./live-reading";
import { SessionNotes } from "./session-notes";
import { useApi } from "./use-api";

interface Props {
  session: SessionState;
  transcripts: Transcript[];
  contexts: Record<string, { status: string; context: UtteranceContext | null }>;
  retrieval: Retrieval | null;
  graphVersion: number;
  onOpenSource: (utteranceId: string) => void;
}

const VIEWS = [
  { id: "reading", label: "Reading" },
  { id: "feeling", label: "Feeling" },
  { id: "context", label: "Context" },
  { id: "related", label: "Related" },
  { id: "chain", label: "EvidenceChain" },
  { id: "note", label: "Note" },
] as const;
type View = (typeof VIEWS)[number]["id"];

/**
 * Read by glancing. Nothing here is a live region, takes focus or scrolls by itself, so new
 * captions never pull the therapist's eyes or keyboard away from the signer. The meeting page
 * supplies the landmark and width.
 */
export function InsightsSidebar({ session, transcripts, contexts, retrieval, graphVersion, onOpenSource }: Props) {
  const [watching, setWatching] = useState<View[]>(["feeling", "context", "related"]);
  const insight = currentInsight(transcripts, contexts);
  const graph = useApi<Graph>(`/sessions/${session.id}/graph`, graphVersion);
  const toggle = (view: View) =>
    setWatching(watching.includes(view) ? watching.filter((one) => one !== view) : [...watching, view]);
  const off = (view: View) => !watching.includes(view);
  return (
    <>
      <div role="group" aria-label="Choose what to watch" className="flex shrink-0 flex-wrap gap-x-1.5 border-b border-line px-4 py-1 sm:px-5">
        {VIEWS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={!off(id)}
            onClick={() => toggle(id)}
            className="group inline-flex min-h-11 items-center text-sm font-medium text-mist aria-pressed:text-slate"
          >
            <span className="inline-flex items-center gap-1 rounded-control border border-line-strong px-2.5 py-1 transition-colors duration-150 group-hover:border-paper group-aria-pressed:border-mint group-aria-pressed:bg-mint">
              {off(id) ? <Plus aria-hidden size={14} /> : <Check aria-hidden size={14} weight="bold" />}
              {label}
            </span>
          </button>
        ))}
      </div>
      <div className="dark-surface relative min-h-0 flex-1 divide-y divide-line overflow-y-auto overscroll-contain pb-5 text-paper">
        {watching.length === 0 && (
          <p className="px-5 py-5 text-[0.9375rem] text-mist">Nothing chosen. Pick what you want to watch above.</p>
        )}
        <Section title="Quiet reading" hidden={off("reading")}>
          <LiveReading sessionId={session.id} version={transcripts.length} onOpenSource={onOpenSource} />
        </Section>
        <Section title="Reported feeling" hidden={off("feeling")}>
          <Feeling insight={insight} earlier={earlierFeeling(transcripts, contexts)} onOpenSource={onOpenSource} />
        </Section>
        <Section title="Current context" hidden={off("context")}>
          <CurrentContext insight={insight} onOpenSource={onOpenSource} />
        </Section>
        <Section title="Related experiences" hidden={off("related")}>
          <Related
            key={retrieval?.for_utterance_id}
            sessionId={session.id}
            retrieval={retrieval}
            allowed={hasScope(session, "client", "memory_retrieval")}
            waiting={insight.status === "empty"}
            onOpenSource={onOpenSource}
          />
        </Section>
        <Section title="EvidenceChain" hidden={off("chain")}>
          {graph.data ? (
            <EvidenceChainPreview
              graph={graph.data}
              topic={insight.topic}
              onOpenSource={onOpenSource}
              onChanged={graph.reload}
            />
          ) : graph.error ? (
            <p className="text-[0.9375rem] text-mist">
              The graph did not load. {graph.error.message}{" "}
              <button type="button" onClick={graph.reload} className="min-h-11 text-paper underline underline-offset-4">
                Try again
              </button>
            </p>
          ) : (
            <Placeholder rows={3} label="Loading the graph" />
          )}
        </Section>
        <Section title="Session note" hidden={off("note")}>
          <SessionNotes sessionId={session.id} clientId={session.client.id} dark />
          {/* rel="opener" lets the new tab inherit this tab's identity while the call keeps running here. */}
          <a href={`/review/${session.id}`} target="_blank" rel="opener" className={`${buttonClass("ghost")} mt-2 -ml-4`}>
            Open the draft summary
            <ArrowSquareOut aria-hidden size={18} />
            <span className="sr-only">in a new tab</span>
          </a>
        </Section>
      </div>
    </>
  );
}

/** Hidden rather than removed, so a half-written note survives. */
function Section({ title, hidden, children }: { title: string; hidden: boolean; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} hidden={hidden} className="px-5 py-5">
      <h3 id={id} className="mb-3 text-base font-semibold">
        {title}
      </h3>
      {children}
    </section>
  );
}

function Placeholder({ rows, label }: { rows: number; label: string }) {
  return (
    <div className="space-y-2.5">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} aria-hidden className="h-4 rounded-sm bg-panel last:w-2/3" />
      ))}
    </div>
  );
}

function SourceButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="-ml-1 inline-flex min-h-11 items-center gap-1 rounded-control px-1 text-sm font-medium text-mint underline-offset-4 hover:underline"
    >
      Open source
      <span className="sr-only"> {label}</span>
      <ArrowUpRight aria-hidden size={14} />
    </button>
  );
}

function Feeling({
  insight,
  earlier,
  onOpenSource,
}: {
  insight: Insight;
  earlier: StatedFeeling | null;
  onOpenSource: Props["onOpenSource"];
}) {
  const { line, status } = insight;
  if (status === "loading") return <Placeholder rows={2} label="Reading the latest line" />;
  if (!line || status === "empty") {
    return (
      <p className="text-[0.9375rem] text-mist">
        Nothing reported yet. A feeling appears here only when the signer states one.
      </p>
    );
  }
  if (status === "error") {
    return <p className="text-[0.9375rem] text-mist">The latest line could not be read. Its caption is unaffected.</p>;
  }
  const reported = insight.items.filter((item) => item.kind === "reported_feeling");
  const feelings = reported.filter((item) => item.subject === "client");
  // Someone else's feeling must never be what a glance takes for the patient's own.
  const others = reported.filter((item) => item.subject === "other");
  if (!feelings.length) {
    return (
      <>
        <p className="text-lg font-medium">{others.length ? "No feeling of their own stated" : "No feeling stated"}</p>
        <p className="mt-1 text-sm text-mist">In the line at {formatClock(line.t_start_ms)}</p>
        <OtherFeelings items={others} />
        {earlier ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4">
            <p className="text-[0.9375rem]">
              <span className="block text-sm text-mist">
                Earlier in this session, {formatClock(earlier.line.t_start_ms)}
              </span>
              {earlier.item.value}{" "}
              <span className="text-mist">({feelingHeading(earlier.item.time_context).toLowerCase()})</span>
            </p>
            <SourceButton
              label={`for ${earlier.item.value} at ${formatClock(earlier.line.t_start_ms)}`}
              onClick={() => onOpenSource(earlier.line.utterance_id)}
            />
          </div>
        ) : null}
      </>
    );
  }
  return (
    <ul className="space-y-4">
      {feelings.map((item) => (
        <li key={item.id}>
          <p className="text-sm text-mist">{feelingHeading(item.time_context)}</p>
          <p className="text-2xl leading-8 font-semibold [overflow-wrap:anywhere]">{item.value}</p>
          <p className="mt-1.5 text-[0.9375rem] leading-6 [overflow-wrap:anywhere]">
            <Quote text={line.text} spans={[item.source_span]} dark />
          </p>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4">
            {line.verification === "confirmed" ? (
              <VerificationStatus dark record={{ verification: "confirmed", corrected: line.state === "corrected" }} />
            ) : (
              <span className="text-sm text-amber">Candidate, not reviewed by signer</span>
            )}
            <SourceButton
              label={`for ${item.value} at ${formatClock(line.t_start_ms)}`}
              onClick={() => onOpenSource(line.utterance_id)}
            />
          </div>
        </li>
      ))}
      {others.length ? (
        <li>
          <OtherFeelings items={others} />
        </li>
      ) : null}
    </ul>
  );
}

function OtherFeelings({ items }: { items: ContextItem[] }) {
  if (!items.length) return null;
  return (
    <p className="mt-1 text-sm text-mist">Said about someone else: {items.map((item) => item.value.toLowerCase()).join(", ")}</p>
  );
}

function CurrentContext({ insight, onOpenSource }: { insight: Insight; onOpenSource: Props["onOpenSource"] }) {
  const { line, status } = insight;
  if (status === "loading") return <Placeholder rows={3} label="Reading the latest line" />;
  if (!line || status === "empty") {
    return <p className="text-[0.9375rem] text-mist">The topic and situation appear after the first complete line.</p>;
  }
  if (status === "error") {
    return <p className="text-[0.9375rem] text-mist">No context for the latest line.</p>;
  }
  const rows = insight.items.filter((item) => item.kind !== "reported_feeling");
  return (
    <>
      {status === "updating" ? (
        <p className="mb-2 text-sm text-amber">Updating. This is from the line before.</p>
      ) : null}
      {insight.topic || rows.length ? (
        <dl className="space-y-2 text-[0.9375rem] leading-6">
          {insight.topic ? (
            <div className="grid grid-cols-[7.75rem_minmax(0,1fr)] gap-2">
              <dt className="text-mist">Topic</dt>
              <dd className="font-medium">{insight.topic}</dd>
            </div>
          ) : null}
          {rows.map((item) => (
            <div key={item.id} className="grid grid-cols-[7.75rem_minmax(0,1fr)] gap-2">
              <dt className="text-mist">{KIND_LABEL[item.kind]}</dt>
              <dd className="[overflow-wrap:anywhere]">
                {item.value} <span className="text-mist">({timeLabel(item.time_context)})</span>
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-[0.9375rem] text-mist">No topic was found in the latest line.</p>
      )}
      {insight.needsClarification ? (
        <p className="mt-2 text-sm text-amber">May need clarifying: {insight.needsClarification}</p>
      ) : null}
      <SourceButton
        label={`for the line at ${formatClock(line.t_start_ms)}`}
        onClick={() => onOpenSource(line.utterance_id)}
      />
    </>
  );
}

function Related({
  sessionId,
  retrieval,
  allowed,
  waiting,
  onOpenSource,
}: {
  sessionId: string;
  allowed: boolean;
  retrieval: Retrieval | null;
  waiting: boolean;
  onOpenSource: Props["onOpenSource"];
}) {
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  if (!allowed)
    return (
      <p className="text-[0.9375rem] text-mist">
        Off. The patient has not turned on memory search for this session, so earlier lines stay hidden.
      </p>
    );
  if (!retrieval) {
    return (
      <p className="text-[0.9375rem] text-mist">
        {waiting
          ? "Earlier lines on the same topic appear here, only from this patient's approved records."
          : "No related records yet."}
      </p>
    );
  }
  const anchor = retrieval.for_utterance_id;
  const results = retrieval.results.filter((record) => !dismissed.includes(record.utterance_id)).slice(0, 3);

  async function dismiss(record: RelatedRecord) {
    setDismissed((ids) => [...ids, record.utterance_id]);
    setProblem(null);
    try {
      await api(`/sessions/${sessionId}/related/dismiss`, {
        body: { from_utterance_id: anchor, to_utterance_id: record.utterance_id },
      });
    } catch (cause) {
      setDismissed((ids) => ids.filter((id) => id !== record.utterance_id));
      setProblem(cause instanceof RequestError ? cause.message : "That was not dismissed. Try again.");
    }
  }

  return (
    <>
      {results.length ? (
        <ul className="divide-y divide-line">
          {results.map((record) => (
            <li key={record.utterance_id} className="py-4 first:pt-0 last:pb-0">
              <p className="text-sm text-mist">
                {record.session_label}, {formatDate(record.occurred_at)}
              </p>
              <p className="mt-1 text-[0.9375rem] leading-6 [overflow-wrap:anywhere]">
                <Quote text={record.quote} spans={record.feelings.map((feeling) => feeling.source_span)} dark />
              </p>
              <p className="mt-1.5 text-sm leading-5 text-mist">{record.reason}</p>
              <div className="flex items-center justify-between">
                <SourceButton
                  label={`from ${record.session_label}`}
                  onClick={() => onOpenSource(record.utterance_id)}
                />
                {anchor ? (
                  <button
                    type="button"
                    onClick={() => dismiss(record)}
                    className="min-h-11 px-1 text-sm text-mist underline-offset-4 hover:underline"
                  >
                    Dismiss<span className="sr-only"> the record from {record.session_label}</span>
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[0.9375rem] text-mist">
          {dismissed.length
            ? "You dismissed the records shown here. They stay saved in history."
            : "No relevant evidence in this patient's approved records."}
        </p>
      )}
      {problem ? (
        <p role="alert" className="mt-2 text-sm">
          {problem}
        </p>
      ) : null}
    </>
  );
}
