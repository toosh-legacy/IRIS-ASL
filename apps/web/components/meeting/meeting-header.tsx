"use client";

import {
  ClosedCaptioningIcon,
  FlaskIcon,
  HourglassMediumIcon,
  ShieldCheckIcon,
  WarningIcon,
  WifiHighIcon,
  WifiSlashIcon,
} from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { hasScope } from "@/components/consent/scopes";
import type { Connection } from "@/lib/session-store";
import type { Role, SessionState } from "@/lib/types";
import { clock, personOf, type CaptionStatus } from "./status";

const CONNECTION: Record<Connection, string> = {
  connecting: "Connecting",
  open: "Connected",
  reconnecting: "Reconnecting",
  closed: "Disconnected",
};
const TONE = { on: "text-mint", busy: "text-amber", off: "text-mist", error: "text-stop" } as const;

export function MeetingHeader({
  session,
  role,
  connection,
  status,
  onConsent,
}: {
  session: SessionState;
  role: Role;
  connection: Connection;
  status: CaptionStatus;
  onConsent: () => void;
}) {
  const online = connection === "open";
  const Wifi = online ? WifiHighIcon : WifiSlashIcon;
  const Captions = { on: ClosedCaptioningIcon, off: ClosedCaptioningIcon, busy: HourglassMediumIcon, error: WarningIcon }[
    status.tone
  ];
  return (
    <header className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-1 border-b border-line px-4 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 text-sm sm:px-5 short:flex-nowrap short:gap-x-4 short:py-1">
      <h1 className="flex min-w-0 flex-1 basis-20 items-baseline sm:basis-40 short:basis-20 short:max-md:shrink-0 gap-3">
        <span className="text-base font-semibold">SignMind</span>
        <span className="truncate text-mist max-[22.5rem]:hidden short:max-md:hidden">{session.label}</span>
      </h1>
      {session.mode === "fixture" && (
        <p className="flex shrink-0 items-center gap-1.5 rounded-control bg-amber px-2.5 py-1 font-semibold whitespace-nowrap text-slate">
          <FlaskIcon aria-hidden size={16} />
          Simulated captions
        </p>
      )}
      <div className="flex w-full min-w-0 items-center gap-x-4 max-[22.5rem]:gap-x-3 sm:w-auto sm:gap-x-5 short:gap-x-3">
        <Elapsed since={session.started_at} />
        <p className={`flex items-center gap-1.5 ${online ? "text-mist" : "text-amber"}`} role="status">
          <Wifi aria-hidden size={18} />
          <span className="max-sm:sr-only short:sr-only">{CONNECTION[connection]}</span>
        </p>
        <p className={`flex min-w-0 items-center gap-1.5 ${TONE[status.tone]}`} role="status">
          <Captions aria-hidden size={18} className="shrink-0" />
          <span className="truncate">{status.label}</span>
        </p>
        <button
          type="button"
          onClick={onConsent}
          className="-mr-2 ml-auto flex min-h-11 items-center gap-1.5 rounded-control px-2 text-mist hover:bg-current/8 sm:ml-0"
        >
          <ShieldCheckIcon aria-hidden size={18} />
          <span className="max-sm:hidden short:hidden">{consentLabel(session, role)}</span>
          <span className="hidden max-sm:inline short:inline">Consent</span>
        </button>
      </div>
    </header>
  );
}

function consentLabel(session: SessionState, role: Role) {
  const mine = hasScope(session, role, "live_processing");
  const other: Role = role === "client" ? "therapist" : "client";
  const theirs = hasScope(session, other, "live_processing");
  if (mine && theirs) return "Both allow captions";
  if (mine) return `${personOf(session, other)} hasn't allowed captions`;
  return theirs ? "You haven't allowed captions" : "Captions not allowed yet";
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
