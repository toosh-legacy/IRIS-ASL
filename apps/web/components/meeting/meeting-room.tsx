"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { hasScope } from "./scopes";
import { Insights } from "@/components/insights/insights";
import { Button, buttonClass } from "@/components/ui/button";
import { NoticePage } from "@/components/ui/notice-page";
import { Sheet } from "@/components/ui/sheet";
import { api, RequestError, type Identity } from "@/lib/api";
import type { SessionState } from "@/lib/types";
import { CallSettings } from "./call-settings";
import { CaptionStrip } from "./caption-strip";
import { CallBar } from "./controls";
import type { DeviceKind } from "./local-media";
import { MeetingHeader } from "./meeting-header";
import { savePrefs, type Prefs } from "./prefs";
import { captionStatus } from "./status";
import { useAutomaticCaptions } from "./use-automatic-captions";
import { useRecordedPatient } from "./use-recorded-patient";
import { useMeeting } from "./use-meeting";
import { VideoStage } from "./video-stage";

const messageOf = (error: unknown, fallback: string) =>
  error instanceof RequestError && error.message ? error.message : fallback;

export function MeetingRoom({
  sessionId,
  identity,
  prefs,
  onLeave,
  onTakeBack,
}: {
  sessionId: string;
  identity: Identity;
  prefs: Prefs;
  onLeave: () => void;
  /** Start again here after another tab took the call. */
  onTakeBack: () => void;
}) {
  const router = useRouter();
  const { role } = identity.user;
  const therapist = role === "therapist";
  const meeting = useMeeting(sessionId, identity, prefs);
  const { media, recognition, socket, local, captions } = meeting;
  const { session, transcripts } = socket.view;
  const [leaving, setLeaving] = useState(false);
  // Open from the start where there is room beside the picture. A phone shows the person first.
  const [insights, setInsights] = useState(() => window.matchMedia("(min-width: 64rem)").matches);
  const recorded = useRecordedPatient(meeting, role);
  useAutomaticCaptions(meeting, role);
  // This tab was set up for another session, so nobody has agreed to this one here yet.
  const unasked = session?.state === "open" && !hasScope(session, role, "live_processing");
  useEffect(() => {
    if (unasked) router.replace(`/setup?session=${encodeURIComponent(sessionId)}`);
  }, [unasked, router, sessionId]);

  if (socket.refusal === "elsewhere")
    return (
      <NoticePage
        dark
        title="This call is open in another tab"
        actions={
          <>
            <Button variant="primary" onClick={onTakeBack}>
              Use it here
            </Button>
            <Link href="/portal" className={buttonClass()}>
              Back to your home page
            </Link>
          </>
        }
      >
        <p>Your camera and microphone are off in this tab. Only one tab at a time can hold your side of the call.</p>
      </NoticePage>
    );
  if (socket.refusal)
    return (
      <NoticePage
        dark
        title={socket.refusal === "auth" ? "Your sign-in has expired" : "You can't open this session"}
        actions={
          <Link href="/" className={buttonClass("primary")}>
            Go to the start page
          </Link>
        }
      >
        <p>
          {socket.refusal === "auth"
            ? "Sign in again, or start a new demo."
            : socket.refusal === "origin"
              ? "The SignMind server doesn't accept connections from this address. Check FRONTEND_ORIGIN."
              : "It may have been removed, or it belongs to someone else."}
        </p>
      </NoticePage>
    );
  if (!session)
    return (
      <NoticePage dark busy title="Joining the session">
        <p>If this takes more than a few seconds, check that the SignMind server is running.</p>
      </NoticePage>
    );
  if (session.state === "ended")
    return (
      <NoticePage
        dark
        title="The session has ended"
        actions={
          <Link href={therapist ? `/review/${sessionId}` : "/portal"} className={buttonClass("primary")}>
            {therapist ? "Review the session" : "Back to your home page"}
          </Link>
        }
      >
        <p>Your camera, microphone and captions are off.</p>
      </NoticePage>
    );

  const status = captionStatus(session, role, captions);
  const end = async () => {
    try {
      await api<SessionState>(`/sessions/${sessionId}/end`, { body: {} });
      router.push(`/review/${sessionId}`);
    } catch (error) {
      toast.error(messageOf(error, "The session didn't end. Try again."));
    }
  };

  const pick = (kind: DeviceKind, deviceId: string | null) => {
    savePrefs({ ...prefs, [kind === "camera" ? "cameraId" : "micId"]: deviceId });
    if (local[kind].track) void media.turnOn(kind, deviceId);
  };

  const latest = transcripts.at(-1);
  const speaking = latest && (latest.state === "provisional" || latest.state === "finalizing") ? latest.speaker : null;
  return (
    <div className="dark-surface meeting-shell flex h-dvh flex-col overflow-hidden bg-slate pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] text-paper tiny:h-auto tiny:min-h-dvh tiny:overflow-visible">
      {socket.connection !== "open" && (
        <p role="status" className="shrink-0 bg-amber px-4 py-2 text-[0.9375rem] font-medium text-slate sm:px-5">
          Connection to SignMind lost. Trying again. New captions won&apos;t show until it&apos;s back.
        </p>
      )}
      {/* The picture sits beside the insights instead of under them, so both hands stay in view. */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row short:flex-row tiny:flex-none">
        <main className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <MeetingHeader session={session} connection={socket.connection} status={status} />
          <VideoStage meeting={meeting} session={session} role={role} speaking={speaking} recorded={recorded} />
          <CaptionStrip
            transcripts={transcripts}
            status={status}
            size={prefs.captionSize}
            shown={prefs.captions}
            doubts={therapist}
            onRetry={() => void recognition.start()}
          />
        </main>
        {therapist && insights ? (
          <Insights session={session} transcripts={transcripts} contexts={socket.view.contexts} />
        ) : null}
      </div>
      <CallBar
        mic={{
          on: local.mic.track !== null,
          starting: local.mic.starting,
          toggle: () => (local.mic.track ? media.turnOff("mic") : void media.turnOn("mic", prefs.micId)),
        }}
        camera={{
          on: local.camera.track !== null,
          starting: local.camera.starting,
          toggle: () => (local.camera.track ? media.turnOff("camera") : void media.turnOn("camera", prefs.cameraId)),
        }}
        captions={{ on: prefs.captions, toggle: () => savePrefs({ ...prefs, captions: !prefs.captions }) }}
        insights={therapist ? { on: insights, toggle: () => setInsights(!insights) } : undefined}
        settings={
          <CallSettings
            size={prefs.captionSize}
            onSize={(captionSize) => savePrefs({ ...prefs, captionSize })}
            devices={local.devices}
            chosen={{ camera: prefs.cameraId, mic: prefs.micId }}
            onPick={pick}
          />
        }
        leaveLabel={therapist ? "End" : "Leave"}
        onLeave={() => (therapist ? setLeaving(true) : onLeave())}
      />

      {therapist && (
        <Sheet place="center" open={leaving} onOpenChange={setLeaving} title="End the call?">
          <div className="flex flex-wrap gap-3">
            <Button variant="stop" onClick={end}>
              End for both
            </Button>
            <Button onClick={onLeave}>Leave, and come back later</Button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
