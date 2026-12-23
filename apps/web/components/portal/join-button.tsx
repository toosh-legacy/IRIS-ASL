"use client";

import { VideoCamera } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { RequestError, api } from "@/lib/api";
import type { Meeting } from "@/lib/types";

export function JoinButton({ meeting, variant = "solid" }: { meeting: Meeting; variant?: "solid" | "primary" }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function join() {
    setBusy(true);
    setProblem(null);
    try {
      const { session_id } = await api<{ session_id: string }>(`/meetings/${meeting.id}/join`, { body: {} });
      router.push(`/setup?session=${session_id}`);
    } catch (cause) {
      setProblem(cause instanceof RequestError ? cause.message : "The call did not open. Try again.");
      setBusy(false);
    }
  }
  return (
    <div>
      <Button variant={variant} disabled={busy} onClick={join}>
        <VideoCamera aria-hidden size={18} />
        {busy ? "Opening" : "Join call"}
        <span className="sr-only"> {meeting.title}</span>
      </Button>
      {problem ? (
        <p role="alert" className="mt-2 max-w-xs text-[0.9375rem]">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
