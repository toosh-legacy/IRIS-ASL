"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { RequestError, api } from "@/lib/api";

interface Settled<T> {
  key: string;
  path: string;
  data: T | null;
  error: RequestError | null;
}
export interface ApiState<T> {
  data: T | null;
  error: RequestError | null;
  /** Nothing to show yet. */
  loading: boolean;
  /** Showing the last good answer while a newer one loads. */
  refreshing: boolean;
  reload: () => void;
}

/**
 * GET with cancellation. `version` refetches the same path; the last answer for that path stays
 * on screen meanwhile. A different path never shows the previous path's data unless
 * `keepPrevious` says the two are views of the same thing.
 */
export function useApi<T>(path: string | null, version: number | string = 0, keepPrevious = false): ApiState<T> {
  const [tick, setTick] = useState(0);
  const [settled, setSettled] = useState<Settled<T> | null>(null);
  const key = `${path} ${version} ${tick}`;

  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    api<T>(path, { signal: controller.signal }).then(
      (data) => {
        if (!controller.signal.aborted) setSettled({ key, path, data, error: null });
      },
      (cause: unknown) => {
        if (controller.signal.aborted) return;
        const error =
          cause instanceof RequestError ? cause : new RequestError("unknown", "Something went wrong. Try again.", 0);
        setSettled((last) => ({ key, path, data: last?.path === path ? last.data : null, error }));
      },
    );
    return () => controller.abort();
  }, [path, key]);

  const usable = path !== null && settled !== null && (settled.path === path || keepPrevious) ? settled : null;
  const current = usable?.key === key;
  return {
    data: usable?.data ?? null,
    error: current ? usable.error : null,
    loading: path !== null && !current && !usable?.data,
    refreshing: path !== null && !current && Boolean(usable?.data),
    reload: useCallback(() => setTick((n) => n + 1), []),
  };
}

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    useCallback(
      (notify) => {
        const list = window.matchMedia(query);
        list.addEventListener("change", notify);
        return () => list.removeEventListener("change", notify);
      },
      [query],
    ),
    () => window.matchMedia(query).matches,
    () => false,
  );
}
