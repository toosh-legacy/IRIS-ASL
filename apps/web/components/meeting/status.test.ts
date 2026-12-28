import { expect, it } from "vitest";
import type { ProcessingState, SessionState } from "@/lib/types";
import { captionStatus, clock } from "./status";

const session = (client: ProcessingState, therapist: ProcessingState, hold: "client" | "therapist" | null = null) =>
  ({
    client: { id: "c", display_name: "Maya" },
    participants: [
      { role: "client", display_name: "Maya" },
      { role: "therapist", display_name: "Dr. Lee" },
    ],
    streams: { client: { state: client, message: null }, therapist: { state: therapist, message: null } },
    processing_hold: hold && { role: hold, user_id: "u" },
  }) as unknown as SessionState;
const idle = { phase: "idle", queue: null, error: null } as const;

it("says who paused captions", () => {
  const held = session("paused", "paused", "client");
  expect(captionStatus(held, "therapist", idle)).toMatchObject({ tone: "off", detail: "Captions are paused by Maya." });
  expect(captionStatus(held, "client", idle).label).toBe("Captions off");
});

it("names whose captions are running", () => {
  expect(captionStatus(session("active", "active"), "client", idle).label).toBe("Captions on");
  expect(captionStatus(session("active", "idle"), "therapist", idle).label).toBe("Captions on for Maya");
  expect(captionStatus(session("idle", "idle"), "client", idle).label).toBe("Captions off");
});

it("reports a failure rather than looking switched off", () => {
  const failed = { phase: "failed", queue: null, error: { code: "x", message: "Out of credits." } } as const;
  expect(captionStatus(session("idle", "idle"), "client", failed)).toMatchObject({
    tone: "error",
    detail: "Out of credits.",
    canRetry: true,
  });
  expect(captionStatus(session("paused", "paused", "client"), "client", failed).detail).toBe("Out of credits.");
  expect(captionStatus(session("paused", "paused", "therapist"), "client", failed).label).toBe("Captions paused");
  expect(captionStatus(session("error", "idle"), "client", idle).tone).toBe("error");
  expect(captionStatus(session("error", "idle"), "therapist", idle).detail).toContain("Maya");
});

it("does not call it a failure when the server captions signing only", () => {
  const off = { phase: "failed", queue: null, error: { code: "speech_off", message: "Off." } } as const;
  expect(captionStatus(session("active", "idle"), "therapist", off)).toMatchObject({ tone: "on", detail: null });
  expect(captionStatus(session("idle", "idle"), "therapist", off)).toMatchObject({ tone: "off", detail: null });
});

it("formats elapsed time", () => {
  expect(clock(-5)).toBe("00:00");
  expect(clock(751_000)).toBe("12:31");
  expect(clock(3_725_000)).toBe("1:02:05");
});
