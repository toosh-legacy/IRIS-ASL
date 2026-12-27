"use client";

import {
  ChartLineUpIcon,
  type Icon,
  MicrophoneIcon,
  MicrophoneSlashIcon,
  PhoneDisconnectIcon,
  SubtitlesIcon,
  SubtitlesSlashIcon,
  VideoCameraIcon,
  VideoCameraSlashIcon,
} from "@phosphor-icons/react";
import type { ComponentProps, ReactNode } from "react";

/** An icon over its name. The name is what the button does, so nobody has to guess or hover. */
export function BarButton({
  icon: Glyph,
  label,
  tone = "plain",
  className = "",
  ...rest
}: { icon: Icon; label: string; tone?: "plain" | "off" | "leave" } & ComponentProps<"button">) {
  const color = { plain: "text-paper hover:bg-panel", off: "text-stop hover:bg-panel", leave: "bg-stop text-slate hover:bg-[#ee8f85]" }[tone];
  return (
    <button
      type="button"
      className={`flex min-h-12 min-w-12 flex-col items-center justify-center gap-0.5 rounded-control px-1.5 py-1 text-xs font-medium whitespace-nowrap transition-colors duration-150 select-none disabled:opacity-50 aria-expanded:bg-panel sm:min-w-18 sm:px-2.5 ${color} ${className}`}
      {...rest}
    >
      <Glyph aria-hidden size={24} />
      {label}
    </button>
  );
}

export interface Toggle {
  on: boolean;
  starting?: boolean;
  toggle: () => void;
}

/** The same two before the call and in it. */
export function MediaButtons({ mic, camera }: { mic: Toggle; camera: Toggle }) {
  return (
    <>
      <BarButton
        icon={mic.on ? MicrophoneIcon : MicrophoneSlashIcon}
        label={mic.on ? "Mute" : "Unmute"}
        tone={mic.on ? "plain" : "off"}
        disabled={mic.starting}
        onClick={mic.toggle}
      />
      <BarButton
        icon={camera.on ? VideoCameraIcon : VideoCameraSlashIcon}
        label={camera.on ? "Stop video" : "Start video"}
        tone={camera.on ? "plain" : "off"}
        disabled={camera.starting}
        onClick={camera.toggle}
      />
    </>
  );
}

/** You on the left, the call in the middle, the way out on the right. One bar, and nothing else floats. */
export function CallBar({
  mic,
  camera,
  captions,
  insights,
  settings,
  leaveLabel,
  onLeave,
}: {
  mic: Toggle;
  camera: Toggle;
  captions: Toggle;
  /** The therapist's side only. */
  insights?: Toggle;
  settings: ReactNode;
  leaveLabel: string;
  onLeave: () => void;
}) {
  return (
    <footer
      role="group"
      aria-label="Call controls"
      className="flex shrink-0 items-center justify-between gap-1 border-t border-line bg-panel-2 px-1.5 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] sm:grid sm:grid-cols-[1fr_auto_1fr] sm:px-3"
    >
      <div className="contents sm:flex sm:gap-1">
        <MediaButtons mic={mic} camera={camera} />
      </div>
      <div className="contents sm:flex sm:gap-1">
        <BarButton
          icon={captions.on ? SubtitlesIcon : SubtitlesSlashIcon}
          label="CC"
          aria-label="CC, captions"
          aria-pressed={captions.on}
          onClick={captions.toggle}
          className="aria-pressed:text-mint"
        />
        {insights ? (
          <BarButton
            icon={ChartLineUpIcon}
            label="Insights"
            aria-expanded={insights.on}
            onClick={insights.toggle}
            className="aria-expanded:text-mint"
          />
        ) : null}
        {settings}
      </div>
      <BarButton icon={PhoneDisconnectIcon} label={leaveLabel} tone="leave" onClick={onLeave} className="justify-self-end" />
    </footer>
  );
}
