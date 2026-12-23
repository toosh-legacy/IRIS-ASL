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
    <section aria-label="Video" className="grid min-h-0 grid-cols-[minmax(0,1fr)_5.5rem] grid-rows-[minmax(0,1fr)_auto] gap-2 p-2 sm:grid-cols-[minmax(0,1fr)_8rem] sm:p-3 lg:grid-cols-[minmax(0,1fr)_11rem] lg:grid-rows-[auto_minmax(0,1fr)] lg:gap-3 xl:grid-cols-[minmax(0,1fr)_13rem] short:grid-cols-[minmax(0,1fr)_5.5rem] short:gap-2 short:p-2">
      <div className="relative min-h-0 overflow-hidden rounded-panel bg-black/40 lg:row-span-2">
        <div key={selfLarge ? "self" : "remote"} className="absolute inset-0">
          {selfLarge ? ownPicture : remotePicture}
        </div>
        <Name text={selfLarge ? (companion ? "Companion mode" : "You") : name} muted={!selfLarge && remote.remoteMedia?.mic === false} />
      </div>
      <div className="min-w-0">
        <div className="relative aspect-[4/3] w-full overflow-hidden rounded-control border border-line bg-black/40">
          <div key={selfLarge ? "remote" : "self"} className="absolute inset-0">
            {selfLarge ? remotePicture : ownPicture}
          </div>
        </div>
        {!failed && (
          <button
            type="button"
            onClick={() => setSwapped(!swapped)}
            className="mt-1 flex min-h-11 w-full items-center gap-2 rounded-control text-left text-sm text-mist hover:bg-current/8 max-lg:justify-center lg:mt-2 lg:px-2"
          >
            <ArrowsLeftRightIcon aria-hidden size={18} className="shrink-0" />
            <span className="max-lg:sr-only">{swapped ? `Show ${name} large` : "Show me large"}</span>
            <span aria-hidden className="lg:hidden">
              Swap
            </span>
          </button>
        )}
      </div>
      {(failed || local.camera.error || local.mic.error) && (
        <div className="max-h-28 min-w-0 overflow-y-auto text-sm text-mist max-lg:col-span-2 lg:max-h-none">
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
      )}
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
