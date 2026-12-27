"use client";

import {
  ClosedCaptioningIcon,
  FlaskIcon,
  HourglassMediumIcon,
  WarningIcon,
  WifiHighIcon,
  WifiSlashIcon,
} from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { Connection } from "@/lib/session-store";
import type { SessionState } from "@/lib/types";
import { clock, type CaptionStatus } from "./status";

const CONNECTION: Record<Connection, string> = {
  connecting: "Connecting",
  open: "Connected",
  reconnecting: "Reconnecting",
  closed: "Disconnected",
};
const TONE = { on: "text-mint", busy: "text-amber", off: "text-mist", error: "text-stop" } as const;

/** Floats over the top edge of the picture, beside your own camera. */
export function MeetingHeader({
  session,
  connection,
  status,
}: {
  session: SessionState;
  connection: Connection;
  status: CaptionStatus;
}) {
  const online = connection === "open";
  const Wifi = online ? WifiHighIcon : WifiSlashIcon;
  const Captions = { on: ClosedCaptioningIcon, off: ClosedCaptioningIcon, busy: HourglassMediumIcon, error: WarningIcon }[
    status.tone
  ];
  return (
    <header className="pointer-events-none absolute top-2 right-26 left-2 z-10 flex flex-wrap items-center gap-2 text-sm sm:right-36 lg:top-3 lg:right-58 lg:left-3 short:right-28">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 rounded-control bg-slate/85 px-2.5 py-1 sm:gap-x-4">
        <h1 className="truncate font-semibold max-sm:sr-only short:sr-only">
          <span className="sr-only">SignMind, </span>
          {session.label}
        </h1>
        <Elapsed since={session.started_at} />
        <p className={`flex items-center gap-1.5 ${online ? "text-mist" : "text-amber"}`} role="status">
          <Wifi aria-hidden size={18} />
          <span className="max-sm:sr-only short:sr-only">{CONNECTION[connection]}</span>
        </p>
        <p className={`flex min-w-0 items-center gap-1.5 ${TONE[status.tone]}`} role="status">
          <Captions aria-hidden size={18} className="shrink-0" />
          <span className="truncate">{status.label}</span>
        </p>
      </div>
      {session.mode === "fixture" && (
        <p className="flex shrink-0 items-center gap-1.5 rounded-control bg-amber px-2.5 py-1 font-semibold whitespace-nowrap text-slate">
          <FlaskIcon aria-hidden size={16} />
          Simulated captions
        </p>
      )}
    </header>
  );
}

function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <p className="text-mist tabular-nums max-[22.5rem]:sr-only">
      <span className="sr-only">Elapsed time </span>
      {clock(now - Date.parse(since))}
    </p>
  );
}
