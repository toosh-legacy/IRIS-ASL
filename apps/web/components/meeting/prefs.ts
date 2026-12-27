import { useSyncExternalStore } from "react";
import type { Role } from "@/lib/types";

/** Choices made on the setup page. Kept per tab, like the identity, because two tabs hold two roles. */
export interface Prefs {
  camera: boolean;
  mic: boolean;
  /** Whether captions are on screen. They are made either way. */
  captions: boolean;
  cameraId: string | null;
  micId: string | null;
  captionSize: number;
  /** The session this tab left on purpose. Back and refresh must not turn the camera on again. */
  left?: string;
}
export const CAPTION_SIZES = [
  { px: 18, label: "Small" },
  { px: 20, label: "Medium" },
  { px: 24, label: "Large" },
  { px: 30, label: "Extra large" },
] as const;

const KEY = "signmind.setup";
const listeners = new Set<() => void>();

export const defaultPrefs = (role: Role): Prefs => ({
  camera: true,
  mic: role === "therapist",
  captions: true,
  cameraId: null,
  micId: null,
  captionSize: 20,
});

export function savePrefs(prefs: Prefs) {
  sessionStorage.setItem(KEY, JSON.stringify(prefs));
  for (const listener of listeners) listener();
}
function read(): string | null {
  return sessionStorage.getItem(KEY);
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Null until setup has been completed in this tab. */
export function usePrefs(): Prefs | null {
  const raw = useSyncExternalStore(subscribe, read, () => null);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Prefs;
  } catch {
    return null;
  }
}

/** A tab opened from another one starts with a copy of its storage, so /join clears the other role's. */
export const clearPrefs = () => sessionStorage.removeItem(KEY);
