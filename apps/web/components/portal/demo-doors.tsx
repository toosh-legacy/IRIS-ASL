"use client";

import { ChalkboardTeacher, HandWaving, type Icon } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useApi } from "@/components/insights/use-api";
import { Button } from "@/components/ui/button";
import { RequestError } from "@/lib/api";
import type { Mode, Role } from "@/lib/types";
import { enterDemo } from "./demo";

const DOORS: { role: Role; label: string; name: string; Icon: Icon }[] = [
  { role: "client", label: "Enter as a patient", name: "Jordan Vale", Icon: HandWaving },
  { role: "therapist", label: "Enter as a therapist", name: "Dr. Mara Ellison", Icon: ChalkboardTeacher },
];

/** Straight into the fictional demo, one button per side. Nothing shows on a server without a demo. */
export function DemoDoors() {
  const router = useRouter();
  const config = useApi<{ demo_available: boolean; mode: Mode }>("/config");
  const [busy, setBusy] = useState<Role | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function enter(role: Role, fresh: boolean) {
    setBusy(role);
    setProblem(null);
    try {
      await enterDemo(role, fresh);
      router.push("/portal");
    } catch (cause) {
      setProblem(cause instanceof RequestError && cause.status !== 401 ? cause.message : "The demo did not open. Try again.");
      setBusy(null);
    }
  }

  if (config.error)
    return (
      <div role="alert" className="space-y-3">
        <p>{config.error.message}</p>
        <Button onClick={config.reload}>Check again</Button>
      </div>
    );
  if (!config.data)
    return (
      <p role="status" className="min-h-44 text-ink-2">
        Checking the server
      </p>
    );
  if (!config.data.demo_available) return <p className="text-ink-2">This server has no demo. Sign in with your account.</p>;
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {DOORS.map(({ role, label, name, Icon }) => (
          <button
            key={role}
            type="button"
            disabled={busy !== null}
            onClick={() => enter(role, false)}
            className="flex min-h-20 touch-manipulation items-center gap-4 rounded-panel border border-line-strong bg-white px-5 py-4 text-left text-ink transition-[scale,background-color] duration-150 ease-out hover:bg-mint/20 active:scale-[0.98] disabled:opacity-60"
          >
            <Icon aria-hidden size={32} className="shrink-0" />
            <span>
              <span className="block font-semibold">{busy === role ? "Opening" : label}</span>
              <span className="block text-[0.9375rem] text-ink-2">{name}, fictional</span>
            </span>
          </button>
        ))}
      </div>
      <p className="max-w-prose text-[0.9375rem] text-ink-2">
        Everyone in the demo is fictional, and this is not for clinical use.
        {config.data.mode === "fixture" ? " The captions are simulated from a written script." : null} To see both sides, open this
        page in a second tab.
      </p>
      <Button
        variant="ghost"
        className="-ml-4 shrink! text-left whitespace-normal!"
        disabled={busy !== null}
        onClick={() => enter("client", true)}
      >
        Start over with a fresh demo
      </Button>
      {problem ? <p role="alert">{problem}</p> : null}
    </div>
  );
}
