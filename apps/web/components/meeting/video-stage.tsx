"use client";

import { ArrowsLeftRightIcon, MicrophoneSlashIcon, UserIcon, VideoCameraSlashIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Role, SessionState } from "@/lib/types";
import { personOf } from "./status";
import type { Meeting } from "./use-meeting";
import { Video } from "./video";

/** The other person large and never covered; your own picture beside it. */
export function VideoStage({ meeting, session, role }: { meeting: Meeting; session: SessionState; role: Role }) {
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
      ? `${name}'s camera is off`
      : online
        ? `Connecting to ${name}`
        : `Waiting for ${name} to join`;

  const remotePicture = (
    <>
      {remote.remote && (
        // Kept mounted while their camera is off, because it also carries their sound.
        <div className={remoteOn ? "" : "invisible"}>
          <Video media={remote.remote} label="Remote video" />
        </div>
      )}
      {!remoteOn && <Empty text={remoteNote} small={selfLarge} person={remote.status !== "connected"} />}
    </>
  );
  const ownPicture = local.camera.track ? (
    <Video media={local.camera.track} label="Your camera" mirrored={!companion} muted fit={selfLarge ? "contain" : "cover"} />
  ) : (
    <Empty text={local.camera.starting ? "Starting your camera" : "Your camera is off"} small={!selfLarge} />
  );

  return (
    <section aria-label="Video" className="flex min-h-0 flex-col gap-2 p-2 sm:p-3 lg:flex-row lg:gap-3">
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-panel bg-black/40">
        <div key={selfLarge ? "self" : "remote"} className="absolute inset-0">
          {selfLarge ? ownPicture : remotePicture}
        </div>
        <Name text={selfLarge ? (companion ? "Companion mode" : "You") : name} muted={!selfLarge && remote.remoteMedia?.mic === false} />
      </div>
      <div className="flex shrink-0 items-start gap-3 lg:w-44 lg:flex-col xl:w-52">
        <div className="relative aspect-[4/3] w-24 shrink-0 overflow-hidden rounded-control border border-line bg-black/40 sm:w-32 lg:w-full">
          <div key={selfLarge ? "remote" : "self"} className="absolute inset-0">
            {selfLarge ? remotePicture : ownPicture}
          </div>
        </div>
        <div className="min-w-0 flex-1 text-sm text-mist lg:w-full lg:flex-none">
          {failed ? (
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
          ) : (
            <button
              type="button"
              onClick={() => setSwapped(!swapped)}
              className="-ml-2 flex min-h-11 items-center gap-2 rounded-control px-2 hover:bg-current/8 lg:ml-0"
            >
              <ArrowsLeftRightIcon aria-hidden size={18} />
              {swapped ? `Show ${name} large` : "Show me large"}
            </button>
          )}
          {local.camera.error && (
            <p role="alert" className="mt-2 text-amber">
              {local.camera.error}
            </p>
          )}
          {local.mic.error && (
            <p role="alert" className="mt-2 text-amber">
              {local.mic.error}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function Name({ text, muted }: { text: string; muted: boolean }) {
  return (
    <p className="absolute top-2 left-2 flex max-w-[60%] items-center gap-1.5 rounded-control bg-slate/85 px-2.5 py-1 text-sm">
      <span className="truncate">{text}</span>
      {muted && <MicrophoneSlashIcon role="img" aria-label="Microphone off" size={16} className="shrink-0 text-mist" />}
    </p>
  );
}

function Empty({ text, small, person = false }: { text: string; small: boolean; person?: boolean }) {
  const Icon = person ? UserIcon : VideoCameraSlashIcon;
  return (
    <div className="absolute inset-0 grid place-content-center justify-items-center gap-2 p-2 text-center text-mist">
      <Icon aria-hidden size={small ? 20 : 36} />
      <p className={small ? "text-xs leading-tight" : "text-base"}>{text}</p>
    </div>
  );
}
