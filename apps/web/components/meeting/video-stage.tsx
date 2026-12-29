"use client";

import { MicrophoneSlashIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Role, SessionState } from "@/lib/types";
import { personOf } from "./status";
import type { Meeting } from "./use-meeting";
import { Video } from "./video";

/**
 * Speaker view: the other person edge to edge, you in the top corner, clear of the signing space.
 * Whoever is speaking or signing has a line around them.
 */
export function VideoStage({
  meeting,
  session,
  role,
  speaking,
  recorded,
}: {
  meeting: Meeting;
  session: SessionState;
  role: Role;
  speaking: Role | null;
  /** The recorded patient, while no real one is here. */
  recorded: MediaStream | null;
}) {
  const [swapped, setSwapped] = useState(false);
  const { remote, local, call } = meeting;
  const otherRole: Role = role === "client" ? "therapist" : "client";
  const name = personOf(session, otherRole);
  const online = session.participants.find((person) => person.role === otherRole)?.online ?? false;
  const failed = remote.status === "failed";
  // With no remote picture this device's camera can still face the signer.
  const companion = failed && local.camera.track !== null;
  const selfLarge = companion || swapped;

  const remoteOn = remote.remote !== null && remote.status !== "connecting" && remote.remoteMedia?.camera !== false;
  const remoteNote = failed
    ? "Video between you isn't available"
    : remote.status === "connected"
      ? "Camera is off"
      : online
        ? "Connecting"
        : session.streams[otherRole].state === "active"
          ? "Simulated for this demo"
          : "Waiting to join";

  const remotePicture = recorded ? (
    <Video media={recorded} label="Recorded patient" muted fit={selfLarge ? "contain" : "fill"} />
  ) : (
    <>
      {remote.remote && (
        // Kept mounted while their camera is off, because it also carries their sound.
        <div className={remoteOn ? "" : "invisible"}>
          <Video media={remote.remote} label="Remote video" fit={selfLarge ? "contain" : "fill"} />
        </div>
      )}
      {!remoteOn && <Avatar name={name} note={remoteNote} small={selfLarge} />}
    </>
  );
  const ownPicture = local.camera.track ? (
    <Video media={local.camera.track} label="Your camera" mirrored={!companion} muted fit={selfLarge ? "fill" : "cover"} />
  ) : (
    <Avatar name="You" note={local.camera.starting ? "Starting your camera" : "Your camera is off"} small={!selfLarge} />
  );

  return (
    <section aria-label="Video" className="relative min-h-0 flex-1 overflow-hidden bg-slate tiny:h-48 tiny:flex-none">
      <div key={selfLarge ? "self" : "remote"} className="absolute inset-0">
        {selfLarge ? ownPicture : remotePicture}
      </div>
      <Speaking on={speaking === (selfLarge ? role : otherRole)} />
      <Name text={selfLarge ? (companion ? "Companion mode" : "You") : recorded ? `${name}, recorded AI signer` : name} muted={!selfLarge && remote.remoteMedia?.mic === false} />
      <div className="absolute top-2 right-2 w-22 sm:w-32 lg:top-3 lg:right-3 lg:w-52 short:w-24">
        <div className="relative aspect-[4/3] overflow-hidden rounded-control border border-line-strong bg-slate">
          <div key={selfLarge ? "remote" : "self"} className="absolute inset-0">
            {selfLarge ? remotePicture : ownPicture}
          </div>
          <Speaking on={speaking === (selfLarge ? otherRole : role)} />
          {!failed && (
            <button
              type="button"
              aria-label={swapped ? `Show ${name} large` : "Show me large"}
              title={swapped ? `Show ${name} large` : "Show me large"}
              onClick={() => setSwapped(!swapped)}
              className="absolute inset-0 z-10 rounded-control"
            />
          )}
        </div>
      </div>
      {(failed || local.camera.error || local.mic.error) && (
        <div className="absolute right-2 bottom-12 left-2 max-h-[45%] max-w-md overflow-y-auto rounded-panel border border-line bg-slate/95 px-4 py-3 text-sm lg:bottom-14 lg:left-3">
          {failed && (
            <>
              <p>
                {companion
                  ? "Companion mode: showing this device's camera. Captions and controls still work."
                  : `Can't connect video with ${name}. Captions and controls still work.`}
              </p>
              <Button className="mt-2" onClick={() => call.retry()}>
                Try video again
              </Button>
            </>
          )}
          {local.camera.error && (
            <p role="alert" className="text-amber not-first:mt-2">
              {local.camera.error}
            </p>
          )}
          {local.mic.error && (
            <p role="alert" className="text-amber not-first:mt-2">
              {local.mic.error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function Name({ text, muted }: { text: string; muted: boolean }) {
  return (
    <p className="absolute bottom-2 left-2 flex max-w-[60%] lg:bottom-3 lg:left-3 items-center gap-1.5 rounded-control bg-slate/85 px-2.5 py-1 text-sm">
      <span className="truncate">{text}</span>
      {muted && <MicrophoneSlashIcon role="img" aria-label="Microphone off" size={16} className="shrink-0 text-mist" />}
    </p>
  );
}

function Speaking({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      data-speaking={on}
      className={`pointer-events-none absolute inset-0 z-10 rounded-control border-3 border-mint transition-opacity duration-150 ${on ? "" : "opacity-0"}`}
    />
  );
}

/** Where a picture would be: who it is, and why there is none. */
function Avatar({ name, note, small }: { name: string; note: string; small: boolean }) {
  const initials = name
    .replace(/^Dr\.? /, "")
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("");
  return (
    <div className="absolute inset-0 grid place-content-center justify-items-center gap-3 bg-panel-2 p-2 text-center">
      {small ? null : (
        <span aria-hidden className="grid size-24 place-content-center rounded-full bg-mint text-4xl font-semibold text-slate short:size-14 short:text-xl lg:size-32 lg:text-5xl">
          {initials}
        </span>
      )}
      <p className={small ? "text-xs leading-tight text-mist" : "text-base"}>
        {small ? null : <span className="block text-xl font-semibold">{name}</span>}
        <span className="text-mist">{note}</span>
      </p>
    </div>
  );
}
