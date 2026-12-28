"use client";

import { PhoneCallIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { joiningAllows } from "@/components/consent/scopes";
import { Button, buttonClass } from "@/components/ui/button";
import { NoticePage } from "@/components/ui/notice-page";
import { api, RequestError } from "@/lib/api";
import { useIdentity, useStore } from "@/lib/session-store";
import type { ConsentState, Role, SessionState } from "@/lib/types";
import { CameraPreview } from "./camera-preview";
import { BarButton, MediaButtons } from "./controls";
import { DevicePicker } from "./device-picker";
import { LocalMedia, type DeviceKind } from "./local-media";
import { defaultPrefs, savePrefs, type Prefs } from "./prefs";

const home = (
  <Link href="/" className={buttonClass("solid")}>
    Go to the start page
  </Link>
);

export function Setup({ sessionId }: { sessionId: string | null }) {
  const identity = useIdentity();
  const [session, setSession] = useState<SessionState | null>(null);
  const [error, setError] = useState<RequestError | null>(null);
  const [attempt, setAttempt] = useState(0);
  const signedIn = Boolean(identity);

  useEffect(() => {
    if (!sessionId || !signedIn) return;
    const abort = new AbortController();
    api<SessionState>(`/sessions/${encodeURIComponent(sessionId)}`, { signal: abort.signal }).then(
      setSession,
      (cause) => {
        if (!abort.signal.aborted)
          setError(cause instanceof RequestError ? cause : new RequestError("unknown", "Something went wrong.", 0));
      },
    );
    return () => abort.abort();
  }, [sessionId, signedIn, attempt]);

  if (identity === null || error?.status === 401)
    return (
      <NoticePage title="This tab isn't signed in" actions={home}>
        <p>Each tab holds its own sign-in. Start a demo or sign in from the start page.</p>
      </NoticePage>
    );
  if (!sessionId || error?.status === 404)
    return (
      <NoticePage title="We couldn't find that session" actions={home}>
        <p>The link may be incomplete, or the demo it belongs to may have expired.</p>
      </NoticePage>
    );
  if (error)
    return (
      <NoticePage
        title="The session didn't load"
        actions={
          <Button
            variant="solid"
            onClick={() => {
              setError(null);
              setAttempt(attempt + 1);
            }}
          >
            Try again
          </Button>
        }
      >
        <p role="alert">{error.message}</p>
      </NoticePage>
    );
  if (!identity || !session) return <NoticePage busy title="Loading your session" />;
  if (session.state === "ended")
    return (
      <NoticePage title="This session has ended" actions={home}>
        <p>There is nothing left to set up.</p>
      </NoticePage>
    );
  return <SetupForm role={identity.user.role} name={identity.user.display_name} session={session} />;
}

function SetupForm({ role, name, session }: { role: Role; name: string; session: SessionState }) {
  const router = useRouter();
  const id = useId();
  const signer = role === "client";
  const fixture = session.mode === "fixture";
  const [prefs, setPrefs] = useState<Prefs>(() => defaultPrefs(role));
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [media] = useState(() => new LocalMedia());
  const { camera, devices } = useStore(media);
  const other = session.participants.find((person) => person.role !== role)?.display_name;
  const otherName = other ?? (signer ? "your therapist" : session.client.display_name);

  useEffect(() => {
    void media.turnOn("camera", null);
    return media.dispose;
  }, [media]);

  const toggleCamera = () => {
    const on = !camera.track;
    setPrefs({ ...prefs, camera: on });
    if (on) void media.turnOn("camera", prefs.cameraId);
    else media.turnOff("camera");
  };
  const pick = (kind: DeviceKind, deviceId: string | null) => {
    setPrefs({ ...prefs, [kind === "camera" ? "cameraId" : "micId"]: deviceId });
    if (kind === "camera" && prefs.camera) void media.turnOn("camera", deviceId);
  };

  const join = async () => {
    setJoining(true);
    setError(null);
    try {
      await api<ConsentState>(`/sessions/${session.id}/consent`, { body: { scopes: joiningAllows(role) } });
      await api(`/sessions/${session.id}/join`, { body: {} });
      // A camera that never started stays off in the meeting, so nobody is asked twice.
      savePrefs({ ...prefs, camera: prefs.camera && !camera.error });
      router.push(`/session/${session.id}`);
    } catch (cause) {
      setError(cause instanceof RequestError ? cause.message : "You weren't able to join. Try again.");
      setJoining(false);
    }
  };

  return (
    <main className="dark-surface grid min-h-dvh place-items-center bg-slate px-4 py-5 text-paper sm:px-8">
      <div className="w-full max-w-3xl [@media(max-height:50rem)]:max-w-2xl">
        <h1 className="text-center text-2xl font-semibold">
          {session.label} with {otherName}
        </h1>
        <div className="mt-4 overflow-hidden rounded-panel border border-line bg-panel-2">
          <CameraPreview media={media} signer={signer} name={name} />
          <div role="group" aria-label="Before you join" className="flex items-start justify-center gap-3 py-3">
            <MediaButtons
              mic={{ on: prefs.mic, toggle: () => setPrefs({ ...prefs, mic: !prefs.mic }) }}
              camera={{ on: camera.track !== null, starting: camera.starting, toggle: toggleCamera }}
            />
            <BarButton
              icon={PhoneCallIcon}
              label={joining ? "Joining" : "Join"}
              tone="join"
              onClick={join}
              disabled={joining}
              aria-describedby={`${id}-agree`}
            />
          </div>
        </div>
        {error && (
          <p role="alert" className="mt-3 text-center text-stop">
            {error}
          </p>
        )}
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <DevicePicker dark kind="camera" devices={devices} value={prefs.cameraId} onPick={(device) => pick("camera", device)} />
          <DevicePicker dark kind="mic" devices={devices} value={prefs.micId} onPick={(device) => pick("mic", device)} />
        </div>
        {typeof RTCPeerConnection === "undefined" && (
          <p role="alert" className="mt-4 rounded-panel border border-amber px-4 py-3">
            <strong className="font-semibold">This browser can&apos;t make video calls.</strong> You can join and read captions,
            but you and {otherName} won&apos;t see each other. Chrome, Edge, Firefox or Safari will work.
          </p>
        )}
        <p id={`${id}-agree`} className="mx-auto mt-4 max-w-2xl text-center text-sm leading-relaxed text-mist">
          {agreement(signer, fixture)} {fixture ? <strong className="font-medium text-amber">Fixture mode: captions are simulated.</strong> : null}
        </p>
      </div>
    </main>
  );
}

/** What joining allows. It has to name everything in `joiningAllows`, in words anyone can follow. */
function agreement(signer: boolean, fixture: boolean) {
  const kept = signer
    ? "By joining, you agree that this session is captioned, and that the captions are saved for your therapist to look back at."
    : "By joining, you agree that this session is captioned and that the captions are saved.";
  const sent = fixture
    ? ""
    : ` To make them, your ${signer ? "video" : "sound"} is sent to Sign-Speak, a separate company, once you are both in the call.`;
  return `${kept}${sent} Video and sound are not recorded.`;
}
