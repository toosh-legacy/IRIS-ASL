"use client";

import { useStore } from "@/lib/session-store";
import type { LocalMedia } from "./local-media";
import { Video } from "./video";

const CORNERS = [
  "top-0 left-0 border-t-2 border-l-2 rounded-tl-control",
  "top-0 right-0 border-t-2 border-r-2 rounded-tr-control",
  "bottom-0 left-0 border-b-2 border-l-2 rounded-bl-control",
  "bottom-0 right-0 border-b-2 border-r-2 rounded-br-control",
];

/** Your own picture. The corners show how much room your hands need. */
export function CameraPreview({ media, signer, name }: { media: LocalMedia; signer: boolean; name: string }) {
  const { camera } = useStore(media);
  return (
    <section aria-label="Camera preview">
      <div className="relative aspect-video bg-slate">
        {camera.track ? (
          <>
            <Video media={camera.track} label="Your camera" mirrored muted />
            <div aria-hidden className="pointer-events-none absolute inset-x-[12%] inset-y-[6%]">
              {CORNERS.map((corner) => (
                <span key={corner} className={`absolute size-7 border-mint ${corner}`} />
              ))}
            </div>
            <p className="absolute inset-x-0 bottom-2 mx-auto w-fit max-w-[90%] rounded-control bg-slate/85 px-3 py-1 text-center text-sm">
              {signer ? "Keep your face and both hands inside the corners" : "Keep your face inside the corners"}
            </p>
          </>
        ) : (
          <div className="absolute inset-0 grid place-content-center p-6 text-center">
            <p className="text-2xl font-semibold">{name}</p>
            <p className="mt-1 text-mist">{camera.starting ? "Starting your camera" : "Your camera is off"}</p>
          </div>
        )}
      </div>
      {camera.error && (
        <p role="alert" className="border-t border-line px-4 py-3 text-[0.9375rem] text-amber">
          {camera.error} You can still join without a camera.
        </p>
      )}
    </section>
  );
}
