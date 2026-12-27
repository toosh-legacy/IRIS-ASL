"use client";

import { ArrowSquareOut } from "@phosphor-icons/react";
import { useState } from "react";
import { openRoleInNewTab } from "@/lib/api";
import type { Meeting, Role } from "@/lib/types";
import { otherDemoPerson } from "./demo";
import { JoinButton } from "./join-button";
import { nextMeeting } from "./model";
import { dayName, timeRange } from "./when";

/** The one thing most visits are for, first on both home pages. */
export function NextCall({ meetings, role }: { meetings: Meeting[]; role: Role }) {
  const meeting = nextMeeting(meetings);
  // Read once: this component only mounts in the browser, after sign-in.
  const [other] = useState(otherDemoPerson);
  const [blocked, setBlocked] = useState(false);
  if (!meeting)
    return (
      <section aria-label="Next call" className="rounded-panel bg-paper-2 p-6">
        <p className="text-lg font-semibold">No call is planned</p>
        <p className="mt-1 text-ink-2">
          {role === "client"
            ? "When your therapist plans one, you can join it from here."
            : "Plan one on the calendar, and the patient sees it right away."}
        </p>
      </section>
    );
  return (
    <section aria-label="Next call" className="dark-surface rounded-panel bg-slate p-5 text-paper sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
        <div>
          <h2 className="text-xl leading-tight font-semibold">
            {meeting.joinable ? "Your call is open" : "Your next call"} with{" "}
            {role === "client" ? meeting.therapist_name : meeting.client.display_name}
          </h2>
          <p className="mt-1 text-mist">
            {meeting.title}. {dayName(meeting.starts_at)}, {timeRange(meeting)}
          </p>
        </div>
        {meeting.joinable ? (
          <JoinButton meeting={meeting} variant="primary" />
        ) : (
          <p className="text-mist">You can join 15 minutes before the start.</p>
        )}
      </div>
      {other ? (
        <div className="mt-3 border-t border-line pt-1 -mb-2 text-[0.9375rem] text-mist">
          Trying this alone?{" "}
          <button
            type="button"
            onClick={() => setBlocked(!openRoleInNewTab(other.user.role, other, "/portal"))}
            className="inline-flex min-h-11 items-center gap-1.5 text-paper underline underline-offset-4"
          >
            Open {other.user.display_name}&apos;s side in a new tab
            <ArrowSquareOut aria-hidden size={18} />
          </button>
          {blocked ? <p role="alert">The browser blocked the new tab. Allow pop-ups for this page, then try again.</p> : null}
        </div>
      ) : null}
    </section>
  );
}
