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

it("tells each person who can start again after a stop", () => {
  const held = session("paused", "paused", "client");
  expect(captionStatus(held, "client", idle).detail).toContain("Only you can start it again");
  expect(captionStatus(held, "therapist", idle)).toMatchObject({ tone: "off", label: "Stopped by Maya" });
  expect(captionStatus(held, "therapist", idle).detail).toContain("Only Maya can allow it again");
});

it("never shows captions as on after a reload left the live stream without a source", () => {
  expect(captionStatus(session("active", "idle"), "client", idle, true)).toMatchObject({
    tone: "busy",
    label: "Captions interrupted",
  });
});

it("names whose captions are running", () => {
  expect(captionStatus(session("active", "active"), "client", idle).label).toBe("Captions on");
  expect(captionStatus(session("active", "idle"), "therapist", idle).label).toBe("Captions on for Maya");
  expect(captionStatus(session("idle", "idle"), "client", idle).label).toBe("Captions off");
});

it("reports a failure rather than looking switched off", () => {
  const failed = { phase: "failed", queue: null, error: { code: "x", message: "Out of credits." } } as const;
  expect(captionStatus(session("idle", "idle"), "client", failed)).toMatchObject({ tone: "error", detail: "Out of credits." });
  expect(captionStatus(session("paused", "paused", "client"), "client", failed).detail).toBe("Out of credits.");
  expect(captionStatus(session("paused", "paused", "therapist"), "client", failed).label).toBe("Stopped by Dr. Lee");
  expect(captionStatus(session("error", "idle"), "client", idle).tone).toBe("error");
  expect(captionStatus(session("error", "idle"), "therapist", idle).detail).toContain("Maya");
});

it("formats elapsed time", () => {
  expect(clock(-5)).toBe("00:00");
  expect(clock(751_000)).toBe("12:31");
  expect(clock(3_725_000)).toBe("1:02:05");
});
