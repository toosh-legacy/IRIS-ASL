"use client";

import { useEffect, useRef, useState } from "react";

/** One picture. `media` is a stream from the other person or a single local track. */
export function Video({
  media,
  label,
  mirrored = false,
  muted = false,
  fit = "contain",
}: {
  media: MediaStream | MediaStreamTrack;
  label: string;
  mirrored?: boolean;
  muted?: boolean;
  fit?: "contain" | "cover";
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.srcObject = media instanceof MediaStream ? media : new MediaStream([media]);
    // Browsers refuse sound without a click, for example after a reload.
    video.play().then(
      () => setBlocked(false),
      (error: Error) => setBlocked(error.name === "NotAllowedError"),
    );
    return () => {
      video.srcObject = null;
    };
  }, [media]);

  return (
    <>
      <video
        ref={ref}
        aria-label={label}
        playsInline
        muted={muted}
        className={`absolute inset-0 size-full ${fit === "contain" ? "object-contain" : "object-cover"} ${mirrored ? "-scale-x-100" : ""}`}
      />
      {blocked && (
        <button
          type="button"
          onClick={() => void ref.current?.play().then(() => setBlocked(false))}
          className="absolute inset-0 z-10 m-auto h-11 w-fit rounded-control bg-mint px-4 font-medium text-slate"
        >
          Start video and sound
        </button>
      )}
    </>
  );
}
