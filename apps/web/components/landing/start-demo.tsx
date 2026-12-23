"use client";

import { ArrowSquareOut } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { useApi } from "@/components/insights/use-api";
import { Button, buttonClass } from "@/components/ui/button";
import { type Identity, RequestError, api, openRoleInNewTab, setIdentity } from "@/lib/api";
import type { Mode } from "@/lib/types";

interface Config {
  mode: Mode;
  demo_available: boolean;
}
interface Launch {
  session_id: string;
  client_id: string;
  therapist: Identity;
  client: Identity;
}

export function StartDemo() {
  const router = useRouter();
  const hint = useId();
  const config = useApi<Config>("/config");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState<Launch | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [clientOpen, setClientOpen] = useState(false);

  const setup = (launch: Launch) => `/setup?session=${launch.session_id}`;
  async function start() {
    setBusy(true);
    setProblem(null);
    try {
      const launch = await api<Launch>("/demo/launch", { body: {} });
      setIdentity(launch.therapist);
      setReady(launch);
    } catch (cause) {
      setProblem(cause instanceof RequestError ? cause.message : "The demo did not start. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (config.error?.code === "network") {
    return (
      <Notice text="The SignMind server is not answering, so the demo can't start right now.">
        <Button variant="solid" onClick={config.reload}>
          Check again
        </Button>
        <SignIn />
      </Notice>
    );
  }
  if (config.data && !config.data.demo_available) {
    return (
      <Notice text="The fictional demo is turned off on this server. You can sign in with an account.">
        <Link href="/login" className={buttonClass("solid")}>
          Sign in
        </Link>
      </Notice>
    );
  }
  if (ready) {
    return (
      <div className="space-y-4">
        <p role="status" id={hint} className="max-w-prose">
          Your demo session is ready. Open the signer&apos;s view in a second tab first, because captions start from
          there. Then go on here as the therapist, with the two windows side by side.
        </p>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <Button
            autoFocus
            aria-describedby={hint}
            variant={clientOpen ? "quiet" : "solid"}
            onClick={() => {
              const opened = openRoleInNewTab("client", ready.client, setup(ready));
              setClientOpen(opened);
              setProblem(
                opened ? null : "The browser blocked the new tab. Allow pop-ups for this page, then try again.",
              );
            }}
          >
            {clientOpen ? "Open the signer's view again" : "Open the signer's view"}
            <ArrowSquareOut aria-hidden size={18} />
          </Button>
          <Button variant={clientOpen ? "solid" : "quiet"} onClick={() => router.push(setup(ready))}>
            Continue as the therapist
          </Button>
        </div>
        {problem ? <p role="alert">{problem}</p> : null}
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <Button variant="solid" disabled={busy} onClick={start} className="max-sm:w-full">
        {busy ? "Starting the demo" : "Start the fictional demo"}
      </Button>
      {problem ? (
        <p role="alert" className="max-w-prose">
          {problem}{" "}
          <Link href="/login" className="underline underline-offset-4">
            Sign in instead
          </Link>
        </p>
      ) : null}
    </div>
  );
}

function SignIn() {
  return (
    <Link href="/login" className={buttonClass("quiet")}>
      Sign in
    </Link>
  );
}
function Notice({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <div role="status" className="space-y-3">
      <p className="max-w-prose">{text}</p>
      <div className="flex flex-wrap gap-3">{children}</div>
    </div>
  );
}

/** Which mode this particular server is in, in words. */
export function ServerMode() {
  const config = useApi<Config>("/config");
  if (!config.data) return null;
  return (
    <p className="mt-6 font-medium">
      {config.data.mode === "fixture" ? "This server is running in demo mode." : "This server is running in live mode."}
    </p>
  );
}
