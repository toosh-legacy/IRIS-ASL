import { CameraIcon, MicrophoneIcon } from "@phosphor-icons/react";
import type { DeviceKind } from "./local-media";

const KINDS = {
  camera: { label: "Camera", input: "videoinput", Icon: CameraIcon },
  mic: { label: "Microphone", input: "audioinput", Icon: MicrophoneIcon },
} as const;

export function DevicePicker({
  kind,
  devices,
  value,
  onPick,
  dark = false,
}: {
  kind: DeviceKind;
  devices: MediaDeviceInfo[];
  value: string | null;
  onPick: (deviceId: string | null) => void;
  dark?: boolean;
}) {
  const { label, input, Icon } = KINDS[kind];
  return (
    <label className="flex min-w-0 items-center gap-2.5">
      <Icon aria-hidden size={20} className="shrink-0" />
      <span className="sr-only">{label}</span>
      <select
        value={value ?? ""}
        onChange={(event) => onPick(event.target.value || null)}
        className={`h-11 w-full min-w-0 rounded-control border px-3 text-[0.9375rem] ${
          dark ? "border-line-strong bg-slate" : "border-ink-2/60 bg-white hover:border-ink-2"
        }`}
      >
        <option value="">Default {label.toLowerCase()}</option>
        {devices
          .filter((device) => device.kind === input && device.deviceId !== "default")
          .map((device) => (
            <option key={device.deviceId} value={device.deviceId}>
              {device.label}
            </option>
          ))}
      </select>
    </label>
  );
}
