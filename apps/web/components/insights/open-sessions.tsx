"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { formatDate } from "@/components/evidence/format";
import { Button, buttonClass } from "@/components/ui/button";
import { RequestError, api } from "@/lib/api";
import type { SessionState, SessionSummary } from "@/lib/types";
import { useApi } from "./use-api";

const CHECK_EVERY_MS = 10_000;

export const setupPath = (sessionId: string) => `/setup?session=${sessionId}`;

/** Only a therapist can open a session; the signer then joins it from their own page. */
export function NewSession({ clientId }: { clientId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setProblem(null);
    try {
      const session = await api<SessionState>("/sessions", { body: { client_id: clientId } });
      router.push(setupPath(session.id));
    } catch (cause) {
      setProblem(cause instanceof RequestError ? cause.message : "The session did not start. Try again.");
      setBusy(false);
    }
  }

  return (
    <div>
      <Button variant="solid" disabled={busy} onClick={start}>
        {busy ? "Starting a session" : "New session"}
      </Button>
      {problem ? (
        <p role="alert" className="mt-2 max-w-xs text-[0.9375rem]">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

/** Where a signer finds the session their therapist opened. Checks by itself while the page is visible. */
export function SessionsToJoin({ clientId }: { clientId: string }) {
  const { data, error, reload } = useApi<{ sessions: SessionSummary[] }>(`/clients/${clientId}/sessions?limit=50`);
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") reload();
    }, CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [reload]);

  const open = data?.sessions.filter((session) => session.state === "open") ?? [];
  return (
    <section aria-labelledby="join-title">
      <h2 id="join-title" className="text-xl font-semibold">
        Join a session
      </h2>
      <div role="status">
        {open.length ? null : (
          <p className="mt-2 max-w-prose text-ink-2">
            {error
              ? "Can't check for open sessions right now. This page keeps trying."
              : data
                ? "No session is open. When your therapist starts one, it appears here."
                : "Checking for an open session."}
          </p>
        )}
      </div>
      {open.length ? (
        <ul className="mt-4 border-t border-paper-line">
          {open.map((session) => (
            <li
              key={session.id}
              className="flex flex-wrap items-center justify-between gap-4 border-b border-paper-line py-4"
            >
              <p>
                <span className="text-lg font-semibold">{session.label}</span>
                <span className="ml-3 text-[0.9375rem] text-ink-2">Opened {formatDate(session.started_at)}</span>
              </p>
              <Link href={setupPath(session.id)} className={buttonClass("solid")}>
                Join<span className="sr-only"> {session.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
