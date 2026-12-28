"use client";

import { GearSixIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { CaptionSize } from "./caption-size";
import { BarButton } from "./controls";
import { DevicePicker } from "./device-picker";
import type { DeviceKind } from "./local-media";

/** A small menu above its button. The call stays in view behind it. */
export function CallSettings({
  size,
  onSize,
  devices,
  chosen,
  onPick,
}: {
  size: number;
  onSize: (size: number) => void;
  devices: MediaDeviceInfo[];
  chosen: Record<DeviceKind, string | null>;
  onPick: (kind: DeviceKind, deviceId: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  return (
    <div
      ref={box}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        setOpen(false);
        box.current?.querySelector("button")?.focus();
      }}
    >
      <BarButton icon={GearSixIcon} label="Settings" tone={open ? "on" : "plain"} aria-expanded={open} aria-controls="call-settings" onClick={() => setOpen(!open)} />
      <div
        id="call-settings"
        role="group"
        aria-label="Settings"
        hidden={!open}
        className="fixed bottom-24 left-1/2 z-40 max-h-[calc(100dvh-7rem)] w-[min(22rem,calc(100vw-1.5rem))] -translate-x-1/2 space-y-3 overflow-y-auto rounded-panel border border-line-strong bg-panel-2 p-4 shadow-[0_12px_32px_-8px_rgb(0_0_0/0.6)]"
      >
        <div className="flex items-center justify-between gap-4">
          <p className="font-medium">Caption size</p>
          <CaptionSize size={size} onSize={onSize} />
        </div>
        <DevicePicker dark kind="camera" devices={devices} value={chosen.camera} onPick={(id) => onPick("camera", id)} />
        <DevicePicker dark kind="mic" devices={devices} value={chosen.mic} onPick={(id) => onPick("mic", id)} />
      </div>
    </div>
  );
}
