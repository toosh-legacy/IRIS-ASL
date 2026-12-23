"use client";

import { CaretLeft, CaretRight, Paperclip } from "@phosphor-icons/react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { RequestError, api } from "@/lib/api";
import type { ClientRef, Meeting, Role } from "@/lib/types";
import { JoinButton } from "./join-button";
import { dayKey, isAhead, monthWeeks } from "./model";
import { RecordCard } from "./record-card";
import { ScheduleForm } from "./schedule-form";
import { dayName, timeRange } from "./when";
import type { useMeetings } from "./use-meetings";

const STATUS: Record<Meeting["status"], string> = {
  open: "Open now",
  upcoming: "Planned",
  ended: "Ended",
  missed: "Did not take place",
  cancelled: "Cancelled",
};

/** Enough to plan by. Any day in the month above opens the rest. */
const FEW = { ahead: 5, all: 10 };

/** Month at a glance, then the meetings themselves with whatever was published for each. */
export function Calendar({
  role,
  calendar,
  clients,
}: {
  role: Role;
  calendar: ReturnType<typeof useMeetings>;
  /** Who a therapist can plan with here. */
  clients?: ClientRef[];
}) {
  const [shown, setShown] = useState(() => new Date());
  const [day, setDay] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [long, setLong] = useState(false);
  const meetings = calendar.data?.meetings ?? [];
  const busy = new Map<string, Meeting[]>();
  for (const meeting of meetings) busy.set(dayKey(meeting.starts_at), [...(busy.get(dayKey(meeting.starts_at)) ?? []), meeting]);
  const listed = day ? (busy.get(day) ?? []) : all ? meetings.toReversed() : meetings.filter(isAhead);
  const few = day ? listed.length : all ? FEW.all : FEW.ahead;
  const today = dayKey(new Date());
  const month = shown.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const turn = (step: number) => setShown(new Date(shown.getFullYear(), shown.getMonth() + step, 1));

  return (
    <section aria-labelledby="calendar-title" className="rounded-panel border border-paper-line bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between">
        <h2 id="calendar-title" className="text-xl font-semibold">
          Meetings
        </h2>
        <div className="-mr-2 flex items-center">
          <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => turn(-1)}>
            <CaretLeft aria-hidden size={18} />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Next month" onClick={() => turn(1)}>
            <CaretRight aria-hidden size={18} />
          </Button>
        </div>
      </div>
      <table className="mt-1 -mx-2 w-[calc(100%+1rem)] table-fixed text-center text-[0.9375rem] tabular-nums">
        <caption aria-live="polite" className="px-2 pb-2 text-left font-medium">
          {month}
        </caption>
        <thead>
          <tr className="text-ink-2">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((name) => (
              <th key={name} scope="col" className="pb-1 text-[0.8125rem] font-normal">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthWeeks(shown.getFullYear(), shown.getMonth()).map((week, index) => (
            <tr key={index}>
              {week.map((date, column) => {
                if (!date) return <td key={column} />;
                const key = dayKey(date);
                const here = busy.get(key)?.length ?? 0;
                const number = <span className={key === today ? "underline decoration-2 underline-offset-4" : ""}>{date.getDate()}</span>;
                return (
                  <td key={column} aria-current={key === today ? "date" : undefined} className="p-px sm:p-0.5">
                    {here ? (
                      <button
                        type="button"
                        aria-pressed={day === key}
                        onClick={() => setDay(day === key ? null : key)}
                        className={`h-11 w-full rounded-control font-semibold transition-colors duration-150 ${
                          day === key ? "bg-slate text-paper" : "bg-mint/45 text-ink hover:bg-mint/70"
                        }`}
                      >
                        {number}
                        <span className="sr-only">
                          {" "}
                          {month}, {here} {here === 1 ? "meeting" : "meetings"}
                        </span>
                      </button>
                    ) : (
                      <span className="inline-flex h-11 items-center">{number}</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      <div role="group" aria-label="Meetings to list" className="mt-4 grid grid-cols-2 gap-1 rounded-control bg-paper-2 p-1">
        {[false, true].map((every) => {
          const on = !day && all === every;
          return (
            <button
              key={String(every)}
              type="button"
              aria-pressed={on}
              onClick={() => {
                setDay(null);
                setAll(every);
                setLong(false);
              }}
              className={`min-h-11 rounded-[6px] text-[0.9375rem] font-medium ${on ? "bg-white shadow-[0_1px_3px_rgb(18_28_34/0.2)]" : "hover:bg-white/60"}`}
            >
              {every ? "All meetings" : "Coming up"}
            </button>
          );
        })}
      </div>

      {calendar.error && !calendar.data ? (
        <div role="alert" className="mt-4 space-y-3">
          <p>Your meetings did not load. {calendar.error.message}</p>
          <Button onClick={calendar.reload}>Try again</Button>
        </div>
      ) : calendar.loading ? (
        <p role="status" className="mt-4 text-ink-2">
          Loading meetings
        </p>
      ) : listed.length ? (
        <>
          <ul className="mt-2 divide-y divide-paper-line">
            {(long ? listed : listed.slice(0, few)).map((meeting) => (
              <MeetingRow key={meeting.id} meeting={meeting} role={role} onChanged={calendar.reload} />
            ))}
          </ul>
          {listed.length > few ? (
            <Button variant="ghost" className="-ml-4" aria-expanded={long} onClick={() => setLong(!long)}>
              {long ? "Show fewer meetings" : `Show all ${listed.length} meetings`}
            </Button>
          ) : null}
        </>
      ) : (
        <p className="mt-4 text-ink-2">
          {role === "client" ? "Nothing planned. Your therapist adds meetings here." : "Nothing planned yet."}
        </p>
      )}
      {role === "therapist" && clients?.length ? <ScheduleForm clients={clients} onSaved={calendar.reload} /> : null}
    </section>
  );
}

function MeetingRow({ meeting, role, onChanged }: { meeting: Meeting; role: Role; onChanged: () => void }) {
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
    <li className="py-4">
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
            {dayName(meeting.starts_at)}, {timeRange(meeting)}
          </p>
          <p className="text-[0.9375rem] text-ink-2">
            With {role === "client" ? meeting.therapist_name : meeting.client.display_name}. {STATUS[meeting.status]}
          </p>
        </div>
        {meeting.joinable ? <JoinButton meeting={meeting} /> : null}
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
      {meeting.status === "ended" && meeting.session_id ? (
        <Link
          href={`/review/${meeting.session_id}`}
          className="inline-flex min-h-11 items-center text-[0.9375rem] font-medium text-mint-deep underline underline-offset-4"
        >
          {role === "client" ? "Check your lines" : "Open the review"}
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
