import { Store } from "@/lib/session-store";

export type DeviceKind = "camera" | "mic";
interface Device {
  track: MediaStreamTrack | null;
  starting: boolean;
  error: string | null;
}
interface LocalMediaState {
  camera: Device;
  mic: Device;
  /** Labels are blank until the browser has granted access once. */
  devices: MediaDeviceInfo[];
}
const OFF: Device = { track: null, starting: false, error: null };
const NAMES = { camera: "camera", mic: "microphone" } as const;

export function describeMediaError(error: unknown, kind: DeviceKind): string {
  const name = NAMES[kind];
  switch (error instanceof Error ? error.name : "") {
    case "NotAllowedError":
      return `Your browser blocked the ${name}. Open the site settings next to the address bar, allow the ${name}, then turn it on here.`;
    case "NotFoundError":
      return `No ${name} was found. Connect one, or carry on without it.`;
    case "NotReadableError":
      return `Another app is using your ${name}. Close it, then turn the ${name} on here.`;
    case "OverconstrainedError":
      return `The ${name} you chose isn't connected any more. Choose another one.`;
    case "SecurityError":
    case "TypeError":
      return `This page can't use the ${name}. Open SignMind on localhost or over https.`;
    default:
      return `The ${name} couldn't start. Check that it's connected, then try again.`;
  }
}

/** Turning a device off stops its track, so the camera light always tells the truth. */
export class LocalMedia extends Store<LocalMediaState> {
  private wanted = { camera: 0, mic: 0 };
  constructor() {
    super({ camera: OFF, mic: OFF, devices: [] });
  }

  async turnOn(kind: DeviceKind, deviceId: string | null) {
    const request = ++this.wanted[kind];
    this.set({ [kind]: { ...this.state[kind], starting: true, error: null } });
    const device = deviceId ? { deviceId: { exact: deviceId } } : {};
    try {
      const stream = await navigator.mediaDevices.getUserMedia(
        kind === "camera"
          ? { video: { ...device, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } }
          : { audio: { ...device, echoCancellation: true, noiseSuppression: true } },
      );
      const [track] = stream.getTracks();
      if (request !== this.wanted[kind]) return track.stop();
      this.state[kind].track?.stop();
      track.onended = () =>
        this.set({ [kind]: { ...OFF, error: `Your ${NAMES[kind]} was disconnected. Reconnect it, then turn it on again.` } });
      this.set({ [kind]: { track, starting: false, error: null } });
      void this.refreshDevices();
    } catch (error) {
      if (request !== this.wanted[kind]) return;
      this.state[kind].track?.stop();
      this.set({ [kind]: { ...OFF, error: describeMediaError(error, kind) } });
    }
  }

  turnOff(kind: DeviceKind) {
    this.wanted[kind]++;
    this.state[kind].track?.stop();
    this.set({ [kind]: OFF });
  }

  dispose = () => {
    this.turnOff("camera");
    this.turnOff("mic");
  };

  refreshDevices = async () => {
    const devices = await navigator.mediaDevices?.enumerateDevices().catch(() => []);
    this.set({ devices: (devices ?? []).filter((device) => device.deviceId && device.label) });
  };
}
