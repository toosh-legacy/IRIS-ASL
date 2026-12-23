import type { RecognitionState } from "@/lib/recognition";
import type { Role, SessionState } from "@/lib/types";

export type Tone = "on" | "busy" | "off" | "error";
export interface CaptionStatus {
  tone: Tone;
  /** A few words for the header. */
  label: string;
  /** What is going on and what to do about it. Null when captions are simply running. */
  detail: string | null;
  /** Left out on small screens, where the captions need the room. */
  more?: string;
}

export const personOf = (session: SessionState, role: Role) =>
  session.participants.find((person) => person.role === role)?.display_name ??
  (role === "client" ? session.client.display_name : "The therapist");

const isBusy = (state: SessionState["streams"][Role]["state"]) => state === "active" || state === "starting";
export const isProcessing = (session: SessionState) =>
  isBusy(session.streams.client.state) || isBusy(session.streams.therapist.state);

/** One reading of both streams, shared by the header, the transcript and the controls. */
export function captionStatus(
  session: SessionState,
  role: Role,
  recognition: Pick<RecognitionState, "phase" | "queue" | "error">,
  /** The server still has our live stream open, but this page isn't feeding it: it was reloaded. */
  orphaned = false,
): CaptionStatus {
  const { processing_hold: hold, streams } = session;
  const otherRole: Role = role === "client" ? "therapist" : "client";
  const other = personOf(session, otherRole);
  // Your own hold gives way to what happened when you tried to start again.
  if (hold && (hold.role !== role || recognition.phase === "idle")) {
    const mine = hold.role === role;
    const who = mine ? "you" : other;
    return {
      tone: "off",
      label: `Stopped by ${who}`,
      detail: mine
        ? "You stopped processing. Nothing is being captioned for either of you. Only you can start it again."
        : `${other} stopped processing. Nothing is being captioned for either of you. Only ${other} can allow it again.`,
    };
  }
  switch (recognition.phase) {
    case "failed":
      return {
        tone: "error",
        label: "Captions unavailable",
        detail: recognition.error?.message ?? "Captions couldn't start. The call is still on.",
      };
    case "retrying":
      return { tone: "busy", label: "Reconnecting captions", detail: "The caption service dropped. Trying again." };
    case "waiting":
      return {
        tone: "busy",
        label: "Waiting for captions",
        detail: recognition.queue
          ? `Waiting for a free caption slot. You're number ${recognition.queue} in line.`
          : "Connecting to the caption service.",
      };
  }
  if (orphaned)
    return {
      tone: "busy",
      label: "Captions interrupted",
      detail: "This page was reloaded while captions were on. Stop processing, then start captions again.",
    };
  const own = streams[role];
  if (own.state === "error")
    return {
      tone: "error",
      label: "Captions unavailable",
      detail: own.message ?? "The caption service stopped. The call is still on.",
    };
  const ownActive = own.state === "active";
  const otherActive = streams[otherRole].state === "active";
  if (ownActive && otherActive) return { tone: "on", label: "Captions on", detail: null };
  if (ownActive) return { tone: "on", label: "Your captions on", detail: null };
  if (own.state === "starting" || recognition.phase === "starting")
    return { tone: "busy", label: "Starting captions", detail: null };
  if (otherActive) return { tone: "on", label: `Captions on for ${other}`, detail: null };
  if (streams[otherRole].state === "error")
    return {
      tone: "error",
      label: "Captions unavailable",
      detail: `Captions stopped working for ${other}. The call is still on.`,
    };
  const finished = [own, streams[otherRole]].find((stream) => stream.code === "script_finished");
  if (finished) return { tone: "off", label: "Demo finished", detail: finished.message, more: "To play it again, choose Start over with a fresh demo on the first page." };
  return { tone: "off", label: "Captions off", detail: null };
}

export function clock(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const two = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(total / 3600);
  const rest = `${two(Math.floor((total % 3600) / 60))}:${two(total % 60)}`;
  return hours ? `${hours}:${rest}` : rest;
}
