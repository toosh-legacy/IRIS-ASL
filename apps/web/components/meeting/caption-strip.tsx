"use client";

import { CheckCircleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Role, SessionState, Transcript } from "@/lib/types";
import { isProcessing, type CaptionStatus } from "./status";
import { lineState, type LineHandlers } from "./transcript-line";
import { Announcer, StatusDetail } from "./transcript-panel";

/**
 * The newest words, directly under the picture so they never cover hands or a face. Its height is
 * reserved, so the picture doesn't resize as people talk. The transcript panel has the rest.
 */
export function CaptionStrip({
  session,
  role,
  transcripts,
  status,
  size,
  shown,
  toCheck,
  asker,
  handlers,
  onCorrect,
}: {
  session: SessionState;
  role: Role;
  transcripts: Transcript[];
  status: CaptionStatus;
  size: number;
  shown: boolean;
  /** Your own line the other person asked you to check. */
  toCheck: Transcript | null;
  asker: string;
  handlers: LineHandlers;
  /** Opens the transcript at this line, ready to edit. */
  onCorrect: (id: string) => void;
}) {
  const lines = transcripts.filter((line) => line.state !== "retracted").slice(-2);
  return (
    <div className="shrink-0">
      <StatusDetail status={status} />
      {toCheck && (
        <p role="status" className="flex flex-wrap items-center gap-x-3 border-b border-line bg-panel-2 px-4 text-[0.9375rem] text-amber sm:px-5">
          <span className="py-1.5">{asker} asked you to check a line.</span>
          <button
            type="button"
            onClick={() => onCorrect(toCheck.utterance_id)}
            className="min-h-11 font-medium text-paper underline underline-offset-4"
          >
            Check it
          </button>
        </p>
      )}
      {shown && (
        <section
          aria-label="Live captions"
          className="flex max-h-[30dvh] min-h-24 flex-col justify-end overflow-y-auto bg-slate px-4 py-1.5 sm:px-5 lg:min-h-28 short:min-h-14"
        >
          {lines.length === 0 ? (
            <p className="m-auto text-[0.9375rem] text-mist">
              {isProcessing(session) ? "Captions are on. The first line will appear here." : "Captions will appear here."}
            </p>
          ) : (
            <ul className="mx-auto w-full max-w-5xl">
              {lines.map((line, index) => (
                <Line
                  key={line.utterance_id}
                  line={line}
                  own={line.speaker === role}
                  older={index < lines.length - 1}
                  size={size}
                  handlers={handlers}
                  onCorrect={onCorrect}
                />
              ))}
            </ul>
          )}
        </section>
      )}
      <Announcer transcripts={transcripts} />
    </div>
  );
}

function Line({
  line,
  own,
  older,
  size,
  handlers,
  onCorrect,
}: {
  line: Transcript;
  own: boolean;
  older: boolean;
  size: number;
  handlers: LineHandlers;
  onCorrect: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const state = lineState(line);
  const settled = line.state === "settled" || line.state === "corrected";
  const confirm = async () => {
    setBusy(true);
    await handlers.act(line, "confirm");
    setBusy(false);
  };
  return (
    <li className={`flex flex-wrap items-center gap-x-4 lg:min-h-12 lg:flex-nowrap ${older ? "text-mist max-lg:hidden short:hidden" : ""}`}>
      <div className="min-w-0 flex-1 max-lg:basis-full lg:flex lg:items-baseline lg:gap-3 short:basis-0">
        <p className="flex shrink-0 items-center gap-x-2 text-sm text-mist">
          <span className="font-semibold text-paper">{line.speaker_name}</span>
          <span className={`flex items-center gap-1 ${state.tone}`}>
            <state.icon aria-hidden size={16} />
            {state.label}
          </span>
        </p>
        <p
          className={`min-w-0 leading-snug break-words ${
            settled ? "" : "underline decoration-amber decoration-dashed decoration-1 underline-offset-4"
          }`}
          style={{ fontSize: `${size / 16}rem` }}
        >
          {line.text}
        </p>
      </div>
      {own && settled && (
        <div className="-ml-3 flex shrink-0 items-center lg:ml-0">
          {line.verification !== "confirmed" && (
            <Button variant="ghost" className="px-3 text-mint" disabled={busy} onClick={confirm}>
              <CheckCircleIcon aria-hidden size={18} />
              Confirm
            </Button>
          )}
          <Button variant="ghost" className="px-3 text-paper" disabled={busy} onClick={() => onCorrect(line.utterance_id)}>
            Correct
          </Button>
        </div>
      )}
    </li>
  );
}
