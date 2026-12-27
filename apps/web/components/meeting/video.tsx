"use client";

import { useEffect, useRef, useState } from "react";

/** The most of a picture that may be cropped to fill its frame. More than this could cut off hands. */
const MAX_CROP = 0.2;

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
  /** `fill` covers the frame when little is lost, and otherwise shows the whole picture. */
  fit?: "contain" | "cover" | "fill";
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [blocked, setBlocked] = useState(false);
  const [fills, setFills] = useState(false);

  useEffect(() => {
    const video = ref.current;
    if (!video || fit !== "fill") return;
    const measure = () => {
      const picture = video.videoWidth / video.videoHeight;
      const frame = video.clientWidth / video.clientHeight;
      setFills(Math.min(picture / frame, frame / picture) >= 1 - MAX_CROP);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(video);
    // Fires on the first frame and again when the other person turns their phone.
    video.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      video.removeEventListener("resize", measure);
    };
  }, [fit]);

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
        className={`absolute inset-0 size-full ${fit === "cover" || (fit === "fill" && fills) ? "object-cover" : "object-contain"} ${mirrored ? "-scale-x-100" : ""}`}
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
