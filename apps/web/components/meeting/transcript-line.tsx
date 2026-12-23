"use client";

import {
  ArrowUUpLeftIcon,
  CheckCircleIcon,
  CircleDashedIcon,
  CircleIcon,
  DotsThreeIcon,
  HourglassMediumIcon,
  PencilSimpleIcon,
  type Icon,
} from "@phosphor-icons/react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Transcript } from "@/lib/types";
import { clock } from "./status";

export type LineAction = "confirm" | "retract" | "request_clarification" | "delete";
export interface LineHandlers {
  /** Resolves to whether it worked. The caller reports failures. */
  act: (line: Transcript, action: LineAction) => Promise<boolean>;
  correct: (line: Transcript, text: string) => Promise<boolean>;
}

export function lineState(line: Transcript): { icon: Icon; label: string; tone: string } {
  const who = line.speaker === "client" ? "signer" : "speaker";
  if (line.state === "retracted") return { icon: ArrowUUpLeftIcon, label: `Withdrawn by ${who}`, tone: "text-mist" };
  if (line.state === "provisional")
    return {
      icon: CircleDashedIcon,
      label: line.source_language === "ase" ? "Translating" : "Transcribing",
      tone: "text-amber",
    };
  if (line.state === "finalizing") return { icon: HourglassMediumIcon, label: "Settling", tone: "text-amber" };
  if (line.state === "corrected") return { icon: PencilSimpleIcon, label: `Corrected by ${who}`, tone: "text-mint" };
  if (line.verification === "confirmed")
    return { icon: CheckCircleIcon, label: `Confirmed by ${who}`, tone: "text-mint" };
  return { icon: CircleIcon, label: "Not reviewed", tone: "text-mist" };
}

/** The scripted demo contains one deliberate mistake. This is what the signer meant. */
const SIMULATED_SUGGESTIONS: Record<string, string> = {
  "I stopped asking for the slides early.": "I started asking for the slides early.",
};

export function TranscriptLine({
  line,
  own,
  asker,
  size,
  editing,
  onEdit,
  handlers,
}: {
  line: Transcript;
  /** Only the person who said it can confirm, correct or withdraw it. */
  own: boolean;
  /** Who asks for clarification: the therapist's name, or null when that's the viewer. */
  asker: string | null;
  size: number;
  editing: boolean;
  onEdit: (id: string | null) => void;
  handlers: LineHandlers;
}) {
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const state = lineState(line);
  const settled = line.state === "settled" || line.state === "corrected";
  const retracted = line.state === "retracted";
  const flagged = line.clarification_requested && line.verification !== "confirmed" && settled;

  const run = async (action: LineAction) => {
    setBusy(true);
    const done = await handlers.act(line, action);
    setBusy(false);
    if (done) {
      setMore(false);
      setDeleting(false);
    }
  };

  return (
    <li
      data-utterance-id={line.utterance_id}
      data-state={line.state}
      className="border-t border-line px-4 py-2.5 first:border-t-0 sm:px-5"
    >
      <div className="flex flex-wrap items-center gap-x-3 text-sm text-mist">
        <span className="font-semibold text-paper">{line.speaker_name}</span>
        <span className="tabular-nums">{clock(line.t_start_ms)}</span>
        <span className={`flex items-center gap-1 ${state.tone}`}>
          <state.icon aria-hidden size={16} />
          {state.label}
        </span>
        {line.persisted && <span>Saved to approved history</span>}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <p
          className={`min-w-0 flex-1 basis-64 py-1 lg:flex-initial lg:basis-auto leading-snug break-words ${retracted ? "text-mist" : ""} ${
            settled || retracted ? "" : "underline decoration-amber decoration-dashed decoration-1 underline-offset-4"
          }`}
          // In rem, so captions also follow the text size set in the browser.
          style={{ fontSize: `${size / 16}rem` }}
        >
          {retracted
            ? own
              ? "You withdrew this line. Say it again whenever you're ready."
              : "This line was withdrawn."
            : line.text}
        </p>
        {!editing && own && settled && (
          <div className="-ml-3 flex items-center sm:ml-0">
            {line.verification !== "confirmed" && (
              <Button variant="ghost" className="px-3 text-mint" disabled={busy} onClick={() => run("confirm")}>
                <CheckCircleIcon aria-hidden size={18} />
                Confirm
              </Button>
            )}
            <Button variant="ghost" className="px-3" disabled={busy} onClick={() => onEdit(line.utterance_id)}>
              Correct
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="More actions"
              aria-expanded={more}
              onClick={() => {
                setMore(!more);
                setDeleting(false);
              }}
            >
              <DotsThreeIcon aria-hidden size={22} weight="bold" />
            </Button>
          </div>
        )}
        {own && retracted && (
          <Button variant="ghost" className="-ml-3 px-3 sm:ml-0" disabled={busy} onClick={() => run("delete")}>
            Delete
          </Button>
        )}
        {!own && asker === null && settled && !flagged && line.verification !== "confirmed" && (
          <Button
            variant="ghost"
            className="-ml-3 px-3 text-mist sm:ml-0"
            disabled={busy}
            onClick={() => run("request_clarification")}
          >
            Ask to check
          </Button>
        )}
      </div>
      {flagged && (
        <p className="pb-1 text-[0.9375rem] text-amber">
          {own && asker !== null
            ? `${asker} asked you to check this line. Confirm it if it's right, or correct it.`
            : `You asked ${line.speaker_name} to check this line.`}
        </p>
      )}
      {more && !editing && settled && own && (
        <div className="flex flex-wrap items-center gap-2 py-1">
          {deleting ? (
            <>
              <p className="mr-2 text-[0.9375rem]">Delete this line and everything made from it?</p>
              <Button variant="stop" disabled={busy} onClick={() => run("delete")}>
                Delete for good
              </Button>
              <Button onClick={() => setDeleting(false)}>Keep it</Button>
            </>
          ) : (
            <>
              <Button disabled={busy} onClick={() => run("retract")}>
                Retract
              </Button>
              <Button onClick={() => setDeleting(true)}>Delete</Button>
              <p className="text-sm text-mist">Retract withdraws the words. Delete removes the line completely.</p>
            </>
          )}
        </div>
      )}
      {editing && (
        <Correction
          line={line}
          onClose={() => onEdit(null)}
          onSave={(text) => handlers.correct(line, text)}
          onRetract={() => handlers.act(line, "retract")}
        />
      )}
    </li>
  );
}

function Correction({
  line,
  onClose,
  onSave,
  onRetract,
}: {
  line: Transcript;
  onClose: () => void;
  onSave: (text: string) => Promise<boolean>;
  onRetract: () => Promise<boolean>;
}) {
  const id = useId();
  const [text, setText] = useState(line.text);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const suggestion = line.provider === "fixture" ? SIMULATED_SUGGESTIONS[line.text] : undefined;
  const next = text.trim();
  const sign = line.speaker === "client";

  useEffect(() => {
    field.current?.focus();
    field.current?.select();
    form.current?.scrollIntoView({ block: "nearest" });
  }, []);

  const run = async (work: () => Promise<boolean>) => {
    setBusy(true);
    if (await work()) onClose();
    else setBusy(false);
  };

  return (
    <form
      ref={form}
      className="max-w-3xl pt-1 pb-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (next && next !== line.text) void run(() => onSave(next));
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <label htmlFor={id} className="text-sm text-mist">
        Corrected text
      </label>
      <textarea
        ref={field}
        id={id}
        value={text}
        rows={1}
        maxLength={2000}
        onChange={(event) => setText(event.target.value)}
        className="mt-1 block field-sizing-content min-h-11 w-full resize-none rounded-control border border-line-strong bg-slate px-3 py-2 text-lg leading-snug text-paper caret-mint"
      />
      {suggestion && text !== suggestion && (
        <button
          type="button"
          onClick={() => {
            setText(suggestion);
            field.current?.focus();
          }}
          className="mt-1 min-h-11 text-left text-[0.9375rem] text-mint underline decoration-1 underline-offset-4"
        >
          Use the simulated suggestion: {suggestion}
        </button>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" disabled={busy || !next || next === line.text}>
          Save correction
        </Button>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="ghost" disabled={busy} onClick={() => run(onRetract)}>
          {sign ? "Withdraw it and sign again" : "Withdraw it and say it again"}
        </Button>
      </div>
      <p className="mt-2 text-sm text-mist">
        {sign
          ? "You don't have to type. Withdraw the line, then sign it again when you're ready. If captions are on, it comes in as a new line."
          : "Or withdraw the line and say it again. If captions are on, it comes in as a new line."}
      </p>
    </form>
  );
}
