"use client";

import { VideoCameraIcon, VideoCameraSlashIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { useStore } from "@/lib/session-store";
import type { LocalMedia } from "./local-media";
import { Video } from "./video";

const CORNERS = [
  "top-0 left-0 border-t-2 border-l-2 rounded-tl-control",
  "top-0 right-0 border-t-2 border-r-2 rounded-tr-control",
  "bottom-0 left-0 border-b-2 border-l-2 rounded-bl-control",
  "bottom-0 right-0 border-b-2 border-r-2 rounded-br-control",
];

export function CameraPreview({
  media,
  signer,
  onToggle,
}: {
  media: LocalMedia;
  signer: boolean;
  onToggle: (on: boolean) => void;
}) {
  const { camera } = useStore(media);
  return (
    <section aria-label="Camera preview">
      <div className="dark-surface relative aspect-video overflow-hidden rounded-panel bg-slate text-paper">
        {camera.track ? (
          <>
            <Video media={camera.track} label="Your camera" mirrored muted />
            <div aria-hidden className="pointer-events-none absolute inset-x-[12%] inset-y-[6%]">
              {CORNERS.map((corner) => (
                <span key={corner} className={`absolute size-7 border-mint ${corner}`} />
              ))}
            </div>
          </>
        ) : (
          <div className="absolute inset-0 grid place-content-center justify-items-center gap-3 p-6 text-center">
            <VideoCameraSlashIcon aria-hidden size={32} className="text-mist" />
            <p className="text-mist">{camera.starting ? "Starting your camera" : "Your camera is off"}</p>
          </div>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 basis-56 text-[0.9375rem] text-ink-2">
          {signer
            ? "Keep your face and both hands inside the corners, with light in front of you."
            : "Keep your face inside the corners, with light in front of you."}
        </p>
        <Button onClick={() => onToggle(!camera.track)} disabled={camera.starting}>
          {camera.track ? <VideoCameraSlashIcon aria-hidden size={20} /> : <VideoCameraIcon aria-hidden size={20} />}
          {camera.track ? "Turn camera off" : "Turn camera on"}
        </Button>
      </div>
      {camera.error && (
        <div role="alert" className="mt-3 rounded-control bg-paper-2 px-4 py-3 text-[0.9375rem]">
          <p>{camera.error}</p>
          <p className="mt-1 text-ink-2">You can still join without a camera.</p>
        </div>
      )}
    </section>
  );
}
