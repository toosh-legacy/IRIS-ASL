"use client";

import {
  EyeSlashIcon,
  MicrophoneIcon,
  MicrophoneSlashIcon,
  PlayIcon,
  SidebarSimpleIcon,
  SignOutIcon,
  StopCircleIcon,
  SubtitlesIcon,
  SubtitlesSlashIcon,
  VideoCameraIcon,
  VideoCameraSlashIcon,
  type Icon,
} from "@phosphor-icons/react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { Button } from "@/components/ui/button";

function MediaButton({
  icon: Glyph,
  label,
  off = false,
  ...rest
}: { icon: Icon; label: string; off?: boolean } & React.ComponentProps<typeof Button>) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>
        <Button size="icon" aria-label={label} className={off ? "border-amber! text-amber!" : ""} {...rest}>
          <Glyph aria-hidden size={22} />
        </Button>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          sideOffset={8}
          className="z-50 rounded-control border border-line bg-panel px-2.5 py-1.5 text-sm text-paper transition-opacity duration-150 starting:opacity-0"
        >
          {label}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

interface Props {
  mic: { on: boolean; starting: boolean; toggle: () => void };
  camera: { on: boolean; starting: boolean; toggle: () => void };
  captions: { shown: boolean; toggle: () => void };
  processing: {
    canStart: boolean;
    canStop: boolean;
    /** Set when someone else holds processing stopped. */
    blockedBy: string | null;
    stopping: boolean;
    /** For a moment after Start, so a double-click cannot also stop. */
    justStarted: boolean;
    start: () => void;
    stop: () => void;
  };
  /** Therapist only. */
  quiet: { on: boolean; toggle: () => void } | null;
  /** Therapist on a narrow screen only. */
  onInsights: (() => void) | null;
  onLeave: () => void;
}

/** Two groups that never mix: your call on the left, caption processing on the right. */
export function Controls({ mic, camera, captions, processing, quiet, onInsights, onLeave }: Props) {
  return (
    <footer className="flex shrink-0 flex-col-reverse gap-2 border-t border-line px-3 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:px-4 md:flex-row md:items-center md:justify-between short:flex-row short:items-center short:justify-between short:px-2 short:pt-1.5 short:pb-[max(0.375rem,env(safe-area-inset-bottom))]">
      <div role="group" aria-label="Your call" className="flex flex-wrap items-center gap-2">
        <MediaButton
          icon={mic.on ? MicrophoneIcon : MicrophoneSlashIcon}
          label={mic.on ? "Mute microphone" : "Unmute microphone"}
          off={!mic.on}
          disabled={mic.starting}
          onClick={mic.toggle}
        />
        <MediaButton
          icon={camera.on ? VideoCameraIcon : VideoCameraSlashIcon}
          label={camera.on ? "Turn camera off" : "Turn camera on"}
          off={!camera.on}
          disabled={camera.starting}
          onClick={camera.toggle}
        />
        <MediaButton
          icon={captions.shown ? SubtitlesIcon : SubtitlesSlashIcon}
          label={captions.shown ? "Hide captions" : "Show captions"}
          off={!captions.shown}
          onClick={captions.toggle}
        />
        <Button onClick={onLeave} className="max-md:ml-auto short:ml-0 short:px-3">
          <SignOutIcon aria-hidden size={20} className="short:max-md:hidden" />
          Leave
        </Button>
      </div>
      <div role="group" aria-label="Caption processing" className="flex flex-wrap items-center gap-2 md:justify-end short:justify-end">
        {processing.blockedBy && (
          <p className="basis-full text-sm text-mist md:basis-auto">Only {processing.blockedBy} can start captions</p>
        )}
        {processing.canStart && (
          <Button variant="primary" className="max-md:flex-1 max-md:px-3 max-[22.5rem]:px-1 max-[22.5rem]:text-sm" onClick={processing.start}>
            <PlayIcon aria-hidden size={20} className="max-sm:hidden short:max-md:hidden" />
            Start captions
          </Button>
        )}
        {processing.canStop && (
          <Button
            variant="stop"
            className="max-md:flex-1 max-md:px-3 max-[22.5rem]:px-1 max-[22.5rem]:text-sm"
            onClick={processing.justStarted ? undefined : processing.stop}
            disabled={processing.stopping}
            // Not `disabled`: keyboard focus moves here from Start, and would land on the microphone instead.
            aria-disabled={processing.justStarted || undefined}
          >
            <StopCircleIcon aria-hidden size={20} className="max-sm:hidden short:max-md:hidden" />
            {processing.stopping ? "Stopping" : "Stop processing"}
          </Button>
        )}
        {quiet && (
          <Button
            aria-pressed={quiet.on}
            onClick={quiet.toggle}
            className={quiet.on ? "border-mint text-mint" : ""}
          >
            <EyeSlashIcon aria-hidden size={20} />
            Quiet mode
          </Button>
        )}
        {onInsights && (
          <Button onClick={onInsights} className="max-md:w-11 max-md:px-0!">
            <SidebarSimpleIcon aria-hidden size={20} className="-scale-x-100" />
            <span className="max-md:sr-only">Insights</span>
          </Button>
        )}
      </div>
    </footer>
  );
}
