"use client";

import { useApi } from "@/components/insights/use-api";
import type { Evidence } from "@/lib/types";
import { Quote } from "./evidence-detail";
import { feelingHeading, formatClock, formatDate } from "./format";

/** Quotes and dates next to each other. The reader compares; nothing here scores or interprets. */
export function FeelingsByDate({
  clientId,
  topic,
  version,
  onOpen,
}: {
  clientId: string;
  topic: string;
  version: number;
  onOpen: (evidence: Evidence) => void;
}) {
  const query = topic ? `?topic=${encodeURIComponent(topic)}` : "";
  const { data, error, loading, reload } = useApi<{ entries: Evidence[] }>(
    `/clients/${clientId}/compare${query}`,
    version,
  );
  const entries = (data?.entries ?? []).filter((entry) => entry.items.some((item) => item.kind === "reported_feeling"));
  return (
    <section aria-labelledby="feelings-title">
      <h2 id="feelings-title" className="text-xl font-semibold">
        Reported feelings by date
      </h2>
      <p className="mt-1 max-w-prose text-ink-2">
        What the signer said about feelings{topic ? ` on ${topic.toLowerCase()}` : ""}, oldest first. SignMind gives no
        score or trend.
      </p>
      {loading ? (
        <p role="status" className="mt-5 text-ink-2">
          Loading reported feelings
        </p>
      ) : error && !data ? (
        <p role="alert" className="mt-5">
          Reported feelings did not load. {error.message}{" "}
          <button type="button" className="min-h-11 underline underline-offset-4" onClick={reload}>
            Try again
          </button>
        </p>
      ) : !entries.length ? (
        <p className="mt-5 max-w-prose text-ink-2">
          No approved line states a feeling here. Lines without a stated feeling are left out, never guessed.
        </p>
      ) : (
        <ol className="mt-5 grid gap-x-8 gap-y-8 border-t border-paper-line pt-5 sm:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))]">
          {entries.map((entry) => (
            <li key={entry.utterance_id} className="flex max-w-md flex-col">
              <p className="text-[0.9375rem] text-ink-2">
                <time dateTime={entry.occurred_at}>{formatDate(entry.occurred_at)}</time>, {entry.session_label}
              </p>
              {entry.items
                .filter((item) => item.kind === "reported_feeling")
                .map((item) => (
                  <p key={item.id} className="mt-2">
                    <span className="block text-2xl leading-8 font-semibold">{item.value}</span>
                    <span className="text-[0.9375rem] text-ink-2">
                      {feelingHeading(item.time_context)}
                      {item.subject === "other" ? ", about someone else" : ""}
                    </span>
                  </p>
                ))}
              <p className="mt-3 mb-1 leading-7 [overflow-wrap:anywhere]">
                <Quote
                  text={entry.text}
                  spans={entry.items.filter((item) => item.kind === "reported_feeling").map((item) => item.source_span)}
                />
              </p>
              <button
                type="button"
                onClick={() => onOpen(entry)}
                className="mt-auto min-h-11 self-start text-[0.9375rem] font-medium text-mint-deep underline underline-offset-4"
              >
                Open source
                <span className="sr-only">
                  {" "}
                  from {entry.session_label} at {formatClock(entry.t_start_ms)}
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
