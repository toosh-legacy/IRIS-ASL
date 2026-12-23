"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { ConsentFields, type ScopeChoices } from "@/components/consent/consent-fields";
import { consentOf, scopesFor } from "@/components/consent/scopes";
import { Button, buttonClass } from "@/components/ui/button";
import { NoticePage } from "@/components/ui/notice-page";
import { api, RequestError } from "@/lib/api";
import { useIdentity, useStore } from "@/lib/session-store";
import type { ConsentState, Role, SessionState } from "@/lib/types";
import { CameraPreview } from "./camera-preview";
import { LocalMedia, type DeviceKind } from "./local-media";
import { CAPTION_SIZES, defaultPrefs, savePrefs, type Prefs } from "./prefs";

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
  const [scopes, setScopes] = useState<ScopeChoices>(() => ({ ...consentOf(session, role)?.scopes }));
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

  const toggleCamera = (on: boolean) => {
    setPrefs({ ...prefs, camera: on });
    if (on) void media.turnOn("camera", prefs.cameraId);
    else media.turnOff("camera");
  };
  const pick = (kind: DeviceKind, deviceId: string) => {
    setPrefs({ ...prefs, [kind === "camera" ? "cameraId" : "micId"]: deviceId || null });
    if (kind === "camera" && prefs.camera) void media.turnOn("camera", deviceId || null);
  };

  const join = async () => {
    setJoining(true);
    setError(null);
    try {
      const allowed = scopesFor(role, session.mode).map(({ scope }) => [scope, scopes[scope] ?? false]);
      await api<ConsentState>(`/sessions/${session.id}/consent`, { body: { scopes: Object.fromEntries(allowed) } });
      await api(`/sessions/${session.id}/join`, { body: {} });
      // A camera that never started stays off in the meeting, so nobody is asked twice.
      savePrefs({ ...prefs, camera: prefs.camera && !camera.error });
      router.push(`/session/${session.id}`);
    } catch (cause) {
      setError(cause instanceof RequestError ? cause.message : "You weren't able to join. Try again.");
      setJoining(false);
    }
  };

  const picker = (kind: DeviceKind, label: string) => (
    <div>
      <label htmlFor={`${id}-${kind}`} className="text-[0.9375rem] font-medium">
        {label}
      </label>
      <select
        id={`${id}-${kind}`}
        value={(kind === "camera" ? prefs.cameraId : prefs.micId) ?? ""}
        onChange={(event) => pick(kind, event.target.value)}
        className="mt-1.5 h-11 w-full min-w-0 rounded-control border border-ink-2/60 bg-white px-3 text-base hover:border-ink-2"
      >
        <option value="">Browser default</option>
        {devices
          .filter((device) => device.kind === (kind === "camera" ? "videoinput" : "audioinput"))
          .filter((device) => device.deviceId !== "default")
          .map((device) => (
            <option key={device.deviceId} value={device.deviceId}>
              {device.label}
            </option>
          ))}
      </select>
    </div>
  );

  return (
    <main className="min-h-dvh bg-paper text-ink">
      <div className="mx-auto max-w-6xl px-5 pt-8 pb-16 sm:px-8 lg:pt-12">
        <header className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
          <h1 className="text-[1.75rem] leading-tight font-semibold">Set up before you join</h1>
          <p className="text-ink-2">
            {session.label}, joining as {name} ({signer ? "patient" : "therapist"})
          </p>
        </header>
        {fixture && (
          <p className="mt-5 rounded-panel border border-amber-deep/40 bg-amber/20 px-4 py-3 leading-relaxed">
            <strong className="font-semibold">Fixture mode: captions are simulated.</strong> They come from a written
            script, not from your signing or speech, and no video leaves your browser for captioning. Your camera is
            only shown to {otherName}, over the encrypted call.
          </p>
        )}

        {typeof RTCPeerConnection === "undefined" && (
          <p role="alert" className="mt-5 rounded-panel border border-amber-deep/40 bg-amber/20 px-4 py-3 leading-relaxed">
            <strong className="font-semibold">This browser can&apos;t make video calls.</strong> You can join and read
            captions, but you and {otherName} won&apos;t see each other. Chrome, Edge, Firefox or Safari will work.
          </p>
        )}

        <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <div className="space-y-8">
            <CameraPreview media={media} signer={signer} onToggle={toggleCamera} />
            <section aria-labelledby={`${id}-devices`}>
              <h2 id={`${id}-devices`} className="text-lg font-semibold">
                Camera and microphone
              </h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {picker("camera", "Camera")}
                {picker("mic", "Microphone")}
              </div>
              <label className="mt-3 flex min-h-11 items-center gap-3">
                <input
                  type="checkbox"
                  checked={prefs.mic}
                  onChange={(event) => setPrefs({ ...prefs, mic: event.target.checked })}
                  className="size-5 accent-mint-deep"
                />
                Join with my microphone on
              </label>
            </section>
            <fieldset>
              <legend className="text-lg font-semibold">I&apos;ll communicate in</legend>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {(["ase", "en"] as const).map((language) => (
                  <Choice
                    key={language}
                    name={`${id}-language`}
                    checked={prefs.language === language}
                    onChange={() => setPrefs({ ...prefs, language, mic: language === "en" })}
                  >
                    {language === "ase" ? "American Sign Language" : "Spoken English"}
                  </Choice>
                ))}
              </div>
              <p className="mt-3 text-[0.9375rem] text-ink-2">{fixture ? "In this demo the captions are simulated, whichever you choose." : languageNote(signer, prefs.language)}</p>
            </fieldset>
            <fieldset>
              <legend className="text-lg font-semibold">Caption size</legend>
              <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(9rem,100%),1fr))] gap-3 sm:grid-cols-4">
                {CAPTION_SIZES.map(({ px, label }) => (
                  <Choice
                    key={px}
                    name={`${id}-size`}
                    checked={prefs.captionSize === px}
                    onChange={() => setPrefs({ ...prefs, captionSize: px })}
                  >
                    {label}
                  </Choice>
                ))}
              </div>
              <p
                className="mt-3 rounded-panel bg-slate px-5 py-4 leading-snug text-paper"
                style={{ fontSize: `${prefs.captionSize / 16}rem` }}
              >
                Captions will look like this.
              </p>
            </fieldset>
          </div>

          <div className="lg:sticky lg:top-8 lg:self-start">
            <section aria-labelledby={`${id}-consent`}>
              <h2 id={`${id}-consent`} className="text-lg font-semibold">
                What you allow
              </h2>
              <p className="mt-1 mb-4 text-ink-2">You can change any of these later, during the session.</p>
              <ConsentFields role={role} mode={session.mode} value={scopes} onChange={setScopes} />
            </section>
            <dl className="mt-6 space-y-4 text-[0.9375rem] leading-relaxed">
              <div>
                <dt className="font-medium">Who can stop it</dt>
                <dd className="text-ink-2">
                  You or {otherName}, at any time. Captions stop for both of you, and only the person who stopped them
                  can allow them again.
                </dd>
              </div>
              <div>
                <dt className="font-medium">Where your data goes</dt>
                <dd className="text-ink-2">{dataNote(fixture, signer, otherName)}</dd>
              </div>
              <div>
                <dt className="font-medium">Explanation in ASL</dt>
                <dd className="text-ink-2">
                  A signed version of this page isn&apos;t available yet. It needs a fluent signer to record and review
                  it.
                </dd>
              </div>
            </dl>
            {error && (
              <p role="alert" className="mt-5 text-stop-deep">
                {error}
              </p>
            )}
            <div className="mt-6 flex flex-wrap gap-3">
              <Button
                variant="solid"
                onClick={join}
                disabled={joining || !scopes.live_processing}
                aria-describedby={`${id}-join`}
                className="flex-1 basis-40"
              >
                {joining ? "Joining" : "Join session"}
              </Button>
              {!scopes.live_processing && (
                <Button onClick={join} disabled={joining} className="flex-1 shrink! basis-52 py-2 whitespace-normal!">
                  Join without captions
                </Button>
              )}
            </div>
            <p id={`${id}-join`} className="mt-3 text-[0.9375rem] text-ink-2">
              {scopes.live_processing
                ? "Captions don't start until you start them in the session."
                : "Turn on live processing to join with captions, or join without them."}
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}

function languageNote(signer: boolean, language: Prefs["language"]) {
  if (signer)
    return language === "ase"
      ? "Captions are made from your signing. Your microphone starts off."
      : "Your microphone starts on, but in this build your captions are made from signing only.";
  return language === "en"
    ? "Captions are made from your speech, so the patient can read what you say."
    : "Your microphone starts off. In this build a therapist's captions are made from speech only.";
}

function dataNote(fixture: boolean, signer: boolean, otherName: string) {
  const call = `Your camera and microphone go to ${otherName} over an encrypted call, which may pass through a relay server, and aren't recorded.`;
  if (fixture) return `${call} Simulated captions are held by the SignMind server while the session is open.`;
  return `${call} While captions are on, your ${signer ? "video" : "sound"} also goes to Sign-Speak, a separate company. Unconfirmed lines are held by the SignMind server only while the session is open.`;
}

function Choice({
  name,
  checked,
  onChange,
  children,
}: {
  name: string;
  checked: boolean;
  onChange: () => void;
  children: React.ReactNode;
}) {
  return (
    <label
      className={`flex min-h-12 cursor-pointer touch-manipulation items-center gap-2.5 rounded-control border px-3 text-[0.9375rem] transition-[background-color,border-color] duration-150 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-mint-deep ${
        checked ? "border-mint-deep bg-mint/20 font-medium" : "border-ink-2/60 bg-white hover:border-ink-2"
      }`}
    >
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onChange}
        className="size-4 shrink-0 accent-mint-deep outline-none"
      />
      <span className="min-w-0">{children}</span>
    </label>
  );
}
