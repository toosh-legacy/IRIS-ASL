"use client";

import { ArrowsOutSimple, X } from "@phosphor-icons/react";
import * as Dialog from "@radix-ui/react-dialog";
import { EvidenceExplorer } from "@/components/evidence/evidence-explorer";
import { formatClock, formatDate } from "@/components/evidence/format";
import { KindMark, Legend } from "@/components/evidence/kind-mark";
import { buttonClass } from "@/components/ui/button";
import type { Evidence, Graph, NodeKind } from "@/lib/types";

const ROW = 72;
/**
 * What a row is best known by: a feeling first, then an action, then the situation. Someone
 * else's feeling or an imagined one must never stand for the signer's.
 */
const PRIORITY = ["reported_feeling", "reported_action", "reported_thought", "situation"] as const;
export function headline(line: Evidence): { kind: NodeKind; text: string } {
  for (const kind of PRIORITY) {
    const item = line.items.find(
      (candidate) =>
        candidate.kind === kind && candidate.subject === "client" && candidate.time_context !== "hypothetical",
    );
    if (item) return { kind: kind === "situation" ? "experience" : kind, text: item.value };
  }
  return { kind: "utterance", text: line.text };
}

/** The newest four records on the active topic, oldest first. */
export function chainFor(graph: Graph, topic: string | null): Evidence[] {
  return Object.values(graph.evidence)
    .filter((line) => topic !== null && line.topic === topic)
    .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at) || a.t_start_ms - b.t_start_ms)
    .slice(-4);
}

export function EvidenceChainPreview({
  graph,
  topic,
  onOpenSource,
  onChanged,
}: {
  graph: Graph;
  topic: string | null;
  onOpenSource: (utteranceId: string) => void;
  onChanged: () => void;
}) {
  const rows = chainFor(graph, topic).map((line) => ({ line, head: headline(line) }));
  if (!rows.length) {
    return <p className="text-[0.9375rem] text-mist">Links appear here once a line has a topic.</p>;
  }
  const height = rows.length * ROW;
  return (
    <div className="space-y-4" data-tone="dark">
      <div className="grid grid-cols-[6.5rem_1.75rem_minmax(0,1fr)] items-center">
        <p className="flex min-h-14 items-center justify-center rounded-[1.75rem] bg-mint px-3 py-2 text-center text-sm leading-[1.125rem] font-semibold text-slate [overflow-wrap:anywhere]">
          {topic}
        </p>
        <svg
          aria-hidden
          viewBox={`0 0 28 ${height}`}
          height={height}
          width={28}
          className="stroke-line-strong"
          fill="none"
          strokeWidth={1.5}
        >
          {rows.map(({ line }, index) => {
            const y = index * ROW + ROW / 2;
            return <path key={line.utterance_id} d={`M0 ${height / 2}C16 ${height / 2} 12 ${y} 28 ${y}`} />;
          })}
        </svg>
        <ul>
          {rows.map(({ line, head }) => (
            <li key={line.utterance_id} style={{ height: ROW }} className="flex items-center">
              <button
                type="button"
                onClick={() => onOpenSource(line.utterance_id)}
                className="flex min-h-15 w-full items-center gap-2 rounded-control px-2 text-left transition-[background-color,transform] duration-150 ease-out hover:bg-paper/8 active:scale-[0.98]"
              >
                <KindMark kind={head.kind} />
                <span className="min-w-0">
                  <span className="sr-only">Open source: </span>
                  <span className="line-clamp-2 text-[0.9375rem] leading-5 font-medium [overflow-wrap:anywhere]">
                    {head.text}
                  </span>
                  <span className="block text-[0.8125rem] leading-4 text-mist">
                    {formatDate(line.occurred_at)}, {formatClock(line.t_start_ms)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="text-mist">
        <Legend kinds={["topic", ...new Set(rows.map(({ head }) => head.kind))]} />
      </div>
      <Dialog.Root>
        <Dialog.Trigger className={`${buttonClass("quiet")} w-full`}>
          <ArrowsOutSimple aria-hidden size={18} />
          Open larger graph
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate/70" />
          <Dialog.Content
            aria-describedby={undefined}
            className="dark-surface fixed inset-0 z-50 overflow-y-auto border-line bg-panel-2 p-4 text-paper sm:inset-6 sm:rounded-panel sm:border sm:p-6"
          >
            <div className="mb-4 flex items-center justify-between gap-4">
              <Dialog.Title className="text-xl font-semibold">EvidenceChain</Dialog.Title>
              <Dialog.Close aria-label="Close graph" className={buttonClass("ghost", "icon")}>
                <X aria-hidden size={20} />
              </Dialog.Close>
            </div>
            <EvidenceExplorer
              graph={graph}
              tone="dark"
              onChanged={onChanged}
              flowClassName="h-[calc(100svh-19rem)] min-h-[30rem]"
            />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
