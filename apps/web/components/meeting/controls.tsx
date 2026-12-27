"use client";

import {
  GearSixIcon,
  ListIcon,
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
import { panelButtonId, panelId, type PanelName } from "./panel";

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
    stopping: boolean;
    /** For a moment after Start, so a double-click cannot also stop. */
    justStarted: boolean;
    start: () => void;
    stop: () => void;
  };
  /** The ones this person has. */
  panels: PanelName[];
  open: PanelName | null;
  onPanel: (name: PanelName) => void;
  onLeave: () => void;
}

const PANELS: Record<PanelName, { icon: Icon; label: string }> = {
  transcript: { icon: ListIcon, label: "Transcript" },
  insights: { icon: SidebarSimpleIcon, label: "Insights" },
  settings: { icon: GearSixIcon, label: "Settings" },
};

/**
 * One bar: caption processing, your call, and what opens beside the picture. Caption processing
 * keeps its own group, because stopping it is not the same as hiding captions or leaving.
 */
export function Controls({ mic, camera, captions, processing, panels, open, onPanel, onLeave }: Props) {
  const compact = "max-lg:px-3 max-[22.5rem]:px-1.5 max-[22.5rem]:text-sm short:px-2.5 short:text-sm";
  return (
    <footer className="flex shrink-0 flex-col gap-2 border-t border-line px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-4 lg:flex-row lg:items-center lg:gap-4 short:flex-row short:items-center short:gap-2 short:px-2 short:pt-1.5">
      <div className="flex items-center gap-2 lg:contents short:contents">
        <div role="group" aria-label="Caption processing" className="flex min-w-0 flex-1 items-center gap-2">
          {processing.canStart && (
            <Button variant="primary" className={`max-lg:flex-1 short:flex-none ${compact}`} onClick={processing.start}>
              <PlayIcon aria-hidden size={20} className="max-sm:hidden short:hidden" />
              Start captions
            </Button>
          )}
          {processing.canStop && (
            <Button
              variant="stop"
              className={`max-lg:flex-1 short:flex-none ${compact}`}
              onClick={processing.justStarted ? undefined : processing.stop}
              disabled={processing.stopping}
              // Not `disabled`: keyboard focus moves here from Start, and would land on the microphone instead.
              aria-disabled={processing.justStarted || undefined}
            >
              <StopCircleIcon aria-hidden size={20} className="max-sm:hidden short:hidden" />
              {processing.stopping ? "Stopping" : "Stop processing"}
            </Button>
          )}
        </div>
        <Button onClick={onLeave} className="max-lg:ml-auto max-sm:w-11 max-sm:px-0! lg:order-2 short:order-2 short:ml-0 short:w-11 short:px-0!">
          <SignOutIcon aria-hidden size={20} />
          <span className="max-sm:sr-only short:sr-only">Leave</span>
        </Button>
      </div>
      <div className="flex items-center justify-between gap-1 lg:contents short:contents">
        <div role="group" aria-label="Your call" className="flex items-center gap-1 sm:gap-2 lg:order-1 short:order-1 short:gap-1">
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
        </div>
        <div role="group" aria-label="Panels" className="flex items-center justify-end gap-1 sm:gap-2 lg:order-3 lg:flex-1 short:order-3 short:gap-1">
          {panels.map((name) => {
            const { icon: Glyph, label } = PANELS[name];
            return (
              <Button
                key={name}
                id={panelButtonId(name)}
                variant="ghost"
                title={label}
                aria-expanded={open === name}
                aria-controls={panelId(name)}
                onClick={() => onPanel(name)}
                className={`max-xl:w-11 max-xl:px-0! xl:px-3 ${open === name ? "border-mint! text-mint!" : ""}`}
              >
                <Glyph aria-hidden size={22} className={name === "insights" ? "-scale-x-100" : ""} />
                <span className="max-xl:sr-only">{label}</span>
              </Button>
            );
          })}
        </div>
      </div>
    </footer>
  );
}
