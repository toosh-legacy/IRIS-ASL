"use client";

import { ArrowRight } from "@phosphor-icons/react";
import { useRef, useState } from "react";
import { Quote } from "@/components/evidence/evidence-detail";
import { formatDate } from "@/components/evidence/format";
import { Button } from "@/components/ui/button";
import { RequestError, api } from "@/lib/api";
import type { Evidence, FeelingLink, Threads } from "@/lib/types";
import type { Kinds } from "./model";
import { TONE } from "./patterns";

const FILTERS = [
  ["all", "All"],
  ["changed", "Turned around"],
  ["returned", "Came back"],
] as const;
const FEW = 6;

/** Pairs of lines from different meetings about the same matter. With `limit`, a short preview. */
export function FeelingLinks({
  threads,
  evidence,
  kinds,
  limit,
  onDismissed,
}: {
  threads: Threads;
  evidence: Evidence[];
  kinds: Kinds;
  limit?: number;
  onDismissed: () => void;
}) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("all");
  const [all, setAll] = useState(false);
  const [note, setNote] = useState("");
  const status = useRef<HTMLParagraphElement>(null);
  const lines = new Map(evidence.map((line) => [line.utterance_id, line]));
  const known = threads.links.filter((link) => lines.has(link.from_utterance_id) && lines.has(link.to_utterance_id));
  const matching = known.filter((link) => filter === "all" || link.kind === filter);
  const shown = matching.slice(0, limit ?? (all ? Infinity : FEW));

  async function dismiss(link: FeelingLink) {
    try {
      await api(`/sessions/${lines.get(link.to_utterance_id)!.session_id}/related/dismiss`, {
        body: { from_utterance_id: link.to_utterance_id, to_utterance_id: link.from_utterance_id },
      });
      setNote("Link removed. Both lines stay saved.");
      onDismissed();
    } catch (cause) {
      setNote(cause instanceof RequestError ? cause.message : "The link was not removed. Try again.");
    }
    // The button that was pressed is gone, so the message takes the focus.
    status.current?.focus();
  }

  return (
    <div>
      {limit === undefined && known.length ? (
        <div role="group" aria-label="Which links" className="mb-4 flex flex-wrap gap-2">
          {FILTERS.map(([id, label]) => (
            <Button key={id} variant={filter === id ? "solid" : "quiet"} aria-pressed={filter === id} onClick={() => setFilter(id)}>
              {label} ({id === "all" ? known.length : known.filter((link) => link.kind === id).length})
            </Button>
          ))}
        </div>
      ) : null}
      <p ref={status} role="status" tabIndex={-1} className="mb-3 text-[0.9375rem] empty:hidden">
        {note}
      </p>
      {shown.length ? (
        <ul className="space-y-3">
          {shown.map((link) => (
            <li
              key={link.from_utterance_id + link.to_utterance_id}
              className="rounded-panel border border-paper-line bg-white p-4 sm:px-6"
            >
              <div className="flex items-start justify-between gap-x-4">
                <h3 className="min-w-0 pt-2.5 font-semibold [overflow-wrap:anywhere]">
                  {link.kind === "changed" ? "Turned around" : "Came back"}
                  <span className="font-normal text-ink-2">{why(link)}</span>
                </h3>
                <Button variant="ghost" className="-mr-4 max-w-[45%] text-ink-2" onClick={() => dismiss(link)}>
                  Not related
                  <span className="sr-only">
                    : {link.from_value} and {link.to_value}
                  </span>
                </Button>
              </div>
              <div className="mt-2 grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:gap-5">
                <Side line={lines.get(link.from_utterance_id)!} about={lines.get(link.from_about_id ?? "")} value={link.from_value} kinds={kinds} />
                <ArrowRight aria-label="then" size={22} className="rotate-90 text-ink-2 sm:mt-1 sm:rotate-0" />
                <Side line={lines.get(link.to_utterance_id)!} about={lines.get(link.to_about_id ?? "")} value={link.to_value} kinds={kinds} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="max-w-prose text-ink-2">
          Nothing to link yet. Two lines join up when they are from different meetings, are about the same matter, and each
          states a feeling.
        </p>
      )}
      {limit === undefined && matching.length > FEW ? (
        <Button className="mt-3" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer links" : `Show all ${matching.length} links`}
        </Button>
      ) : null}
    </div>
  );
}

function why(link: FeelingLink): string {
  const parts = [];
  if (link.topic) parts.push(`both about ${link.topic.toLowerCase()}`);
  if (link.shared.length) parts.push(`close words: ${link.shared.join(", ")}`);
  return `, ${parts.length ? parts.join("; ") : "close in meaning"}`;
}

function Side({ line, about, value, kinds }: { line: Evidence; about?: Evidence; value: string; kinds: Kinds }) {
  return (
    <div className="min-w-0">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.9375rem] text-ink-2">
        <span className={`rounded-control border px-2 py-0.5 font-medium text-ink ${TONE[kinds.get(value)?.direction ?? 0].chip}`}>
          {value}
        </span>
        {formatDate(line.occurred_at)}
      </p>
      <p className="mt-2 leading-7 [overflow-wrap:anywhere]">
        {about ? (
          <span className="text-ink-2">
            <Quote text={about.text} />{" "}
          </span>
        ) : null}
        <Quote text={line.text} spans={line.items.filter((item) => item.value === value).map((item) => item.source_span)} />
      </p>
    </div>
  );
}
