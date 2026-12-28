"use client";

import { Paperclip } from "@phosphor-icons/react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { RequestError, api } from "@/lib/api";
import type { Meeting, Role } from "@/lib/types";
import { JoinButton } from "./join-button";
import { RecordCard } from "@/components/records/record-card";
import { timeRange } from "./when";

const STATUS: Record<Meeting["status"], string> = {
  open: "Open now",
  upcoming: "Planned",
  ended: "Ended",
  missed: "Did not take place",
  cancelled: "Cancelled",
};

/** One meeting in full, with whatever was published for it. `join` is off when the card above already offers it. */
export function MeetingRow({ meeting, role, join, onChanged }: { meeting: Meeting; role: Role; join: boolean; onChanged: () => void }) {
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const off = meeting.status === "cancelled";
  const cancellable = role === "therapist" && meeting.status === "upcoming" && !meeting.session_id;
  async function cancel() {
    try {
      await api(`/meetings/${meeting.id}/cancel`, { body: {} });
      onChanged();
    } catch (cause) {
      setProblem(cause instanceof RequestError ? cause.message : "That did not work. Try again.");
    }
    setAsking(false);
  }
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className={cancellable ? "min-w-0 flex-1" : "min-w-0"}>
          <div className="flex items-center justify-between gap-3">
            <h3 className={`font-semibold [overflow-wrap:anywhere] ${off ? "line-through" : ""}`}>{meeting.title}</h3>
            {cancellable && !asking ? (
              <Button variant="ghost" className="-my-2.5 -mr-4 text-ink-2" onClick={() => setAsking(true)}>
                Cancel<span className="sr-only"> meeting {meeting.title}</span>
              </Button>
            ) : null}
          </div>
          <p className="text-[0.9375rem]">
            {timeRange(meeting)}
          </p>
          <p className="text-[0.9375rem] text-ink-2">
            With {role === "client" ? meeting.therapist_name : meeting.client.display_name}. {STATUS[meeting.status]}
          </p>
        </div>
        {join && meeting.joinable ? <JoinButton meeting={meeting} /> : null}
      </div>
      {meeting.records.map((record) => (
        <details key={record.id} className="group mt-1">
          <summary className="flex min-h-11 list-none items-center gap-2 rounded-control text-[0.9375rem] font-medium text-mint-deep [&::-webkit-details-marker]:hidden">
            <Paperclip aria-hidden size={18} className="shrink-0" />
            <span className="underline underline-offset-4 [overflow-wrap:anywhere]">{record.title}</span>
            {role === "therapist" && !record.published_at ? <span className="font-normal text-ink-2">Personal</span> : null}
          </summary>
          <div className="pb-2 pl-7">
            <RecordCard record={record} bare />
          </div>
        </details>
      ))}
      {role === "therapist" && meeting.status === "ended" && meeting.session_id ? (
        <Link
          href={`/review/${meeting.session_id}`}
          className="inline-flex min-h-11 items-center text-[0.9375rem] font-medium text-mint-deep underline underline-offset-4"
        >
          Transcript and summary
          <span className="sr-only"> from {meeting.title}</span>
        </Link>
      ) : null}
      {cancellable && asking ? (
        <div className="-ml-4 flex flex-wrap">
          <Button variant="ghost" className="text-stop-deep" autoFocus onClick={cancel}>
            Yes, cancel it
          </Button>
          <Button variant="ghost" onClick={() => setAsking(false)}>
            Keep it
          </Button>
        </div>
      ) : null}
      {problem ? (
        <p role="alert" className="text-[0.9375rem]">
          {problem}
        </p>
      ) : null}
    </li>
  );
}
