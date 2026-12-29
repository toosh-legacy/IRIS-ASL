import { useEffect } from "react";
import { hasScope } from "./scopes";
import type { Role } from "@/lib/types";
import type { Meeting } from "./use-meeting";

/** Long enough for the other person to come back from a dropped connection or a reload. */
const ALONE_LIMIT_MS = 5_000;

/**
 * Captions run by themselves for the whole call. Nobody starts them. A demo begins as soon as one
 * person is in, because the simulation speaks for the other. Real captions wait until both are in,
 * and end when one leaves, so nobody's video is sent anywhere while they sit alone. A failure is
 * left for the person to see.
 */
export function useAutomaticCaptions({ store, recognition, socket, local, captions }: Meeting, role: Role) {
  const { session } = socket.view;
  const own = session?.streams[role];
  const running = own?.state === "active" || own?.state === "starting";
  const both = Boolean(session && session.participants.length > 1 && session.participants.every((person) => person.online));
  // A recording is the other person in a live demo, until the patient comes.
  const answered = both || (session?.recorded_patient === true && role === "therapist");
  const track = role === "client" ? local.camera.track : local.mic.track;
  const ready =
    session?.state === "open" &&
    socket.connection === "open" &&
    hasScope(session, role, "live_processing") &&
    (session.processing_hold === null || session.processing_hold.role === role) &&
    (session.mode === "fixture" ? !running : answered && track !== null) &&
    captions.phase === "idle" &&
    own?.state !== "error" &&
    own?.code !== "script_finished";
  // The page was reloaded, and the server still has a live stream that nothing here is feeding.
  const orphaned = running;
  useEffect(() => {
    if (!ready) return;
    // A moment's wait: when a call ends, its streams close just before the news of the end arrives.
    const timer = setTimeout(() => {
      if (orphaned) void recognition.halt().then(store.applySession, () => {});
      else void recognition.start();
    }, 400);
    return () => clearTimeout(timer);
  }, [ready, orphaned, recognition, store]);

  const alone = session?.mode === "live" && !answered && captions.phase !== "idle" && captions.phase !== "failed";
  useEffect(() => {
    if (!alone) return;
    const timer = setTimeout(() => recognition.leave(), ALONE_LIMIT_MS);
    return () => clearTimeout(timer);
  }, [alone, recognition]);
}
