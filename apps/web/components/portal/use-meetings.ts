import { useEffect } from "react";
import { useApi } from "@/components/insights/use-api";
import type { Meeting } from "@/lib/types";

const CHECK_EVERY_MS = 10_000;

/** Checks again by itself while the page is visible, so what the other person adds turns up. */
export function useFresh<T>(path: string | null) {
  const state = useApi<T>(path);
  const { reload } = state;
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === "visible") reload();
    };
    const timer = setInterval(check, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [reload]);
  return state;
}

export const useMeetings = (clientId?: string) =>
  useFresh<{ meetings: Meeting[] }>(`/meetings${clientId ? `?client_id=${encodeURIComponent(clientId)}` : ""}`);
