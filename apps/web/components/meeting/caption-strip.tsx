"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { mayBeMisread } from "@/components/insights/event-model";
import type { Transcript } from "@/lib/types";
import type { CaptionStatus } from "./status";

/**
 * The newest words from both people, directly under the picture so they never cover hands or a face.
 * Its height is reserved, so the picture doesn't resize as people talk.
 */
export function CaptionStrip({
  transcripts,
  status,
  size,
  shown,
  doubts,
  onRetry,
}: {
  transcripts: Transcript[];
  status: CaptionStatus;
  size: number;
  shown: boolean;
  /** Say which lines may be misread. */
  doubts: boolean;
  onRetry: () => void;
}) {
  const lines = transcripts.filter((line) => line.state !== "retracted").slice(-2);
  return (
    <div className="shrink-0">
      <StatusDetail status={status} onRetry={onRetry} />
      {shown && (
        <section
          aria-label="Live captions"
          className="flex max-h-[30dvh] min-h-24 flex-col justify-end overflow-y-auto bg-slate px-4 py-1.5 sm:px-5 lg:min-h-28 short:min-h-14"
        >
          <ul className="mx-auto w-full max-w-4xl space-y-1 text-center">
            {lines.map((line, index) => {
              const settled = line.state === "settled" || line.state === "corrected";
              return (
                <li
                  key={line.utterance_id}
                  data-utterance-id={line.utterance_id}
                  data-state={line.state}
                  className={`leading-snug [overflow-wrap:anywhere] ${index < lines.length - 1 ? "text-mist max-lg:hidden short:hidden" : ""} ${settled ? "" : "opacity-85"}`}
                  // In rem, so captions also follow the text size set in the browser.
                  style={{ fontSize: `${size / 16}rem` }}
                >
                  <span className="mr-2 font-semibold text-mint">{line.speaker_name}</span>
                  {line.text}
                  {doubts && mayBeMisread(line) ? <span className="ml-2 text-[0.75em] text-amber">May be misread</span> : null}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <Announcer transcripts={transcripts} />
    </div>
  );
}

/** Only when something needs saying. While captions simply run, there is nothing here. */
function StatusDetail({ status, onRetry }: { status: CaptionStatus; onRetry: () => void }) {
  if (!status.detail) return null;
  const error = status.tone === "error";
  return (
    <div className={`flex flex-wrap items-center gap-x-4 border-b border-line bg-panel-2 px-4 py-1.5 text-[0.9375rem] sm:px-5 ${error ? "text-stop" : status.tone === "busy" ? "text-amber" : "text-paper"}`}>
      <p role={error ? "alert" : "status"}>{status.detail}</p>
      {status.canRetry ? (
        <Button size="sm" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

/** Reads out each line once, when its words have settled. Unfinished captions are never spoken. */
function Announcer({ transcripts }: { transcripts: Transcript[] }) {
  const region = useRef<HTMLDivElement>(null);
  const spoken = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    const first = spoken.current === null;
    const said = (spoken.current ??= new Map());
    const fresh = transcripts.filter(
      (line) =>
        (line.state === "settled" || line.state === "corrected") && said.get(line.utterance_id) !== line.text,
    );
    for (const line of fresh) said.set(line.utterance_id, line.text);
    if (!first && fresh.length && region.current)
      region.current.textContent = fresh.map((line) => `${line.speaker_name}: ${line.text}`).join(" ");
  }, [transcripts]);
  return <div ref={region} aria-live="polite" className="sr-only" />;
}
