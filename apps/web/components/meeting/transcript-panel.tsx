"use client";

import { ArrowDownIcon } from "@phosphor-icons/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { hasScope } from "@/components/consent/scopes";
import { Button } from "@/components/ui/button";
import type { Role, SessionState, Transcript } from "@/lib/types";
import { isProcessing, personOf, type CaptionStatus } from "./status";
import { TranscriptLine, type LineHandlers } from "./transcript-line";

const NEAR_BOTTOM = 40;
const shape = (box: HTMLElement) => `${box.clientWidth} ${box.clientHeight} ${box.scrollHeight}`;

export function TranscriptPanel({
  session,
  role,
  transcripts,
  size,
  editing,
  onEdit: setEditing,
  handlers,
}: {
  session: SessionState;
  role: Role;
  transcripts: Transcript[];
  size: number;
  /** The line being corrected. Held above, because the caption strip can open one too. */
  editing: string | null;
  onEdit: (id: string | null) => void;
  handlers: LineHandlers;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  /** The box as it was when last pinned. A different one means the layout moved, not the person. */
  const pinnedBox = useRef("");
  const [following, setFollowing] = useState(true);
  const pinned = following && editing === null;

  useLayoutEffect(() => {
    const box = scroller.current;
    if (!pinned || !box) return;
    const pin = () => {
      box.scrollTop = box.scrollHeight;
      pinnedBox.current = shape(box);
    };
    pin();
    const observer = new ResizeObserver(pin);
    observer.observe(box);
    if (box.firstElementChild) observer.observe(box.firstElementChild);
    return () => observer.disconnect();
  }, [pinned, transcripts, size]);

  const saves = hasScope(session, role, "transcript_persistence");

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <p className="shrink-0 border-b border-line px-4 py-2 text-sm text-mist sm:px-5 short:hidden">
        {saves
          ? "Each person confirms their own lines. A confirmed line is saved."
          : "Confirming marks your line as right. It isn't saved, because you haven't allowed saving."}
      </p>
      <div
        ref={scroller}
        tabIndex={0}
        role="region"
        aria-label="Caption history"
        onScroll={({ currentTarget: box }) => {
          const near = box.scrollHeight - box.scrollTop - box.clientHeight < NEAR_BOTTOM;
          // Turning the phone also scrolls. Only a person scrolling up stops the captions following.
          if (near || !pinned || shape(box) === pinnedBox.current) setFollowing(near);
        }}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain -outline-offset-2"
      >
        {transcripts.length === 0 ? (
          <p className="px-4 py-5 text-[0.9375rem] text-mist sm:px-5">{emptyText(session)}</p>
        ) : (
          <ul aria-label="Captions">
            {transcripts.map((line) => (
              <TranscriptLine
                key={line.utterance_id}
                line={line}
                own={line.speaker === role}
                asker={role === "therapist" ? null : personOf(session, "therapist")}
                size={size}
                editing={editing === line.utterance_id}
                onEdit={setEditing}
                handlers={handlers}
              />
            ))}
          </ul>
        )}
      </div>
      {!following && editing === null && (
        <Button
          variant="primary"
          className="absolute bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap shadow-[0_6px_16px_-4px_rgb(0_0_0/0.5)]"
          onClick={() => setFollowing(true)}
        >
          <ArrowDownIcon aria-hidden size={18} />
          Jump to latest
        </Button>
      )}
    </div>
  );
}

/** What is going on with processing, and who can change it. Shown even while captions are hidden. */
export function StatusDetail({ status }: { status: CaptionStatus }) {
  if (!status.detail) return null;
  return (
    <p
      role={status.tone === "error" ? "alert" : "status"}
      className={`shrink-0 border-b border-line bg-panel-2 px-4 py-1.5 text-[0.9375rem] sm:px-5 sm:py-2.5 ${
        status.tone === "error" ? "text-stop" : status.tone === "busy" ? "text-amber" : "text-paper"
      }`}
    >
      {status.detail}
      {status.more ? <span className="max-sm:hidden short:hidden"> {status.more}</span> : null}
    </p>
  );
}

function emptyText(session: SessionState) {
  if (session.processing_hold) return "No captions yet.";
  if (isProcessing(session)) return "Captions are on. The first line will appear here.";
  return session.mode === "fixture"
    ? "Captions are off. Choose Start captions to play the simulated conversation."
    : "Captions are off. Choose Start captions when you're ready.";
}

/** Reads out each line once, when its words have settled. Unfinished captions are never spoken. */
export function Announcer({ transcripts }: { transcripts: Transcript[] }) {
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
