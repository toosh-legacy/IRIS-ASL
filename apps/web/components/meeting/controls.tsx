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

const TONES = {
  plain: "bg-line text-paper group-hover:bg-[#3d525d]",
  /** Your microphone or camera is off. */
  off: "bg-stop/20 text-stop group-hover:bg-stop/30",
  /** Captions or insights are showing. */
  on: "bg-mint/20 text-mint group-hover:bg-mint/30",
  leave: "bg-stop text-slate group-hover:bg-[#ee8f85]",
  join: "bg-mint text-slate group-hover:bg-[#93dbd2]",
};

/** A circle over its name. Every control of the call has this one shape, so only the icon and word differ. */
export function BarButton({
  icon: Glyph,
  label,
  tone = "plain",
  ...rest
}: { icon: Icon; label: string; tone?: keyof typeof TONES } & Omit<ComponentProps<"button">, "className">) {
  return (
    <button
      type="button"
      className="group flex w-12 flex-col items-center gap-1 rounded-control text-xs font-medium whitespace-nowrap select-none disabled:opacity-50 sm:w-16"
      {...rest}
    >
      <span className={`grid size-11 place-content-center rounded-full transition-colors duration-150 sm:size-12 ${TONES[tone]}`}>
        <Glyph aria-hidden size={24} />
      </span>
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

/** Every control in one group in the middle, the way out last. Nothing else floats. */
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
      className="flex shrink-0 items-start justify-center gap-0.5 border-t border-line bg-panel-2 px-1 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] min-[23rem]:gap-2 sm:gap-3"
    >
      <MediaButtons mic={mic} camera={camera} />
      <BarButton
        icon={captions.on ? SubtitlesIcon : SubtitlesSlashIcon}
        label="CC"
        aria-label="CC, captions"
        aria-pressed={captions.on}
        tone={captions.on ? "on" : "plain"}
        onClick={captions.toggle}
      />
      {insights ? (
        <BarButton
          icon={ChartLineUpIcon}
          label="Insights"
          aria-expanded={insights.on}
          tone={insights.on ? "on" : "plain"}
          onClick={insights.toggle}
        />
      ) : null}
      {settings}
      <BarButton icon={PhoneDisconnectIcon} label={leaveLabel} tone="leave" onClick={onLeave} />
    </footer>
  );
}
