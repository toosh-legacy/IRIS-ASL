"use client";

import { useApi } from "@/components/insights/use-api";
import type { Mode } from "@/lib/types";

/** Which mode this particular server is in, in words. */
export function ServerMode() {
  const config = useApi<{ mode: Mode }>("/config");
  if (!config.data) return null;
  return (
    <p className="mt-6 font-medium">
      {config.data.mode === "fixture" ? "This server is running in demo mode." : "This server is running in live mode."}
    </p>
  );
}
