import type { ApiError, Role, User } from "./types";

export const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export class RequestError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Identity is per tab, so one browser can hold the therapist and client views side by side. */
export interface Identity {
  token: string;
  user: User;
}
const KEY = "signmind.identity";

export function getIdentity(): Identity | null {
  if (typeof window === "undefined") return null;
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Identity | null;
  } catch {
    return null;
  }
}
export function setIdentity(identity: Identity | null) {
  if (identity) sessionStorage.setItem(KEY, JSON.stringify(identity));
  else sessionStorage.removeItem(KEY);
}

export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  const identity = getIdentity();
  if (identity) headers.Authorization = `Bearer ${identity.token}`;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/api${path}`, {
      method: options.method ?? (options.body === undefined ? "GET" : "POST"),
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    });
  } catch (cause) {
    if (options.signal?.aborted) throw cause;
    throw new RequestError("network", "Can't reach the SignMind server. Check that it is running.", 0);
  }
  if (response.status === 204) return undefined as T;
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = (data as ApiError | null)?.error;
    throw new RequestError(
      error?.code ?? "unknown",
      error?.message ?? "Something went wrong. Try again.",
      response.status,
    );
  }
  return data as T;
}

/**
 * Hands the other demo role to a new tab. The token travels by postMessage to our own origin,
 * never in a URL. The /join page announces itself and waits for it.
 */
export function openRoleInNewTab(role: Role, identity: Identity, path: string) {
  const tab = window.open(`/join?role=${role}`, "_blank");
  if (!tab) return false;
  const listener = (event: MessageEvent) => {
    if (event.origin !== window.location.origin || event.source !== tab) return;
    if ((event.data as { type?: string } | null)?.type !== "signmind.join.ready") return;
    window.removeEventListener("message", listener);
    tab.postMessage({ type: "signmind.join", identity, path }, window.location.origin);
  };
  window.addEventListener("message", listener);
  return true;
}
