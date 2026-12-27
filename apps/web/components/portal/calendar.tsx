"use client";

import { ArrowCounterClockwise, Bell, CalendarBlank, CaretLeft, CaretRight, Prohibit, VideoCamera, type Icon } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { ClientRef, Reminder, Role } from "@/lib/types";
import { MeetingRow } from "./meeting-row";
import { calendarDays, dayKey, monthWeeks, type CalendarItem, type CalendarKind } from "./model";
import { ReminderForm, ReminderRow } from "./reminders";
import { ScheduleForm } from "./schedule-form";
import { useFresh, type useMeetings } from "./use-meetings";
import { shortTime } from "./when";

/** The key beside the calendar. Each colour also has an icon and a word, so none is needed alone. */
const KINDS: Record<CalendarKind, { label: string; Icon: Icon; chip: string; dot: string }> = {
  open: { label: "Open now", Icon: VideoCamera, chip: "bg-mint-deep text-paper", dot: "bg-mint-deep" },
  planned: { label: "Planned meeting", Icon: CalendarBlank, chip: "bg-mint/55 text-ink", dot: "bg-mint" },
  reminder: { label: "Reminder", Icon: Bell, chip: "bg-amber/55 text-ink", dot: "bg-amber" },
  past: { label: "Past meeting", Icon: ArrowCounterClockwise, chip: "bg-paper-line/70 text-ink", dot: "bg-ink-2" },
  off: { label: "Cancelled or missed", Icon: Prohibit, chip: "bg-stop/20 text-ink line-through", dot: "bg-stop" },
};
const KIND_LIST = Object.keys(KINDS) as CalendarKind[];
const PER_DAY = 3;
const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

const parse = (key: string) => new Date(`${key}T12:00`);
const fullDate = (key: string) =>
  parse(key).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

/** Every month takes six rows, so turning the page never moves anything. */
const sixWeeks = (weeks: (Date | null)[][]) => [
  ...weeks,
  ...Array.from({ length: 6 - weeks.length }, () => Array<null>(7).fill(null)),
];

/**
 * The calendar stays put on the left. Everything that changes is on the right: what the page adds
 * with `top`, what each colour means, and the chosen day in full. On a phone they stack.
 */
export function Calendar({
  role,
  calendar,
  clients,
  clientId,
  highlight,
  top,
}: {
  role: Role;
  calendar: ReturnType<typeof useMeetings>;
  /** Who a therapist can plan with here. */
  clients?: ClientRef[];
  /** One patient's calendar. */
  clientId?: string;
  /** Keep this person's colours and turn the others plain. */
  highlight?: string | null;
  top?: ReactNode;
}) {
  const reminders = useFresh<{ reminders: Reminder[] }>(`/reminders${clientId ? `?client_id=${encodeURIComponent(clientId)}` : ""}`);
  const today = dayKey(new Date());
  const [day, setDay] = useState(today);
  const [shown, setShown] = useState(() => new Date());
  const [hidden, setHidden] = useState<CalendarKind[]>([]);
  const grid = useRef<HTMLTableElement>(null);
  const moved = useRef(false);

  const all = reminders.data?.reminders ?? [];
  const days = calendarDays(calendar.data?.meetings ?? [], all);
  const on = (key: string) => (days.get(key) ?? []).filter((item) => !hidden.includes(item.kind));
  const late = day === today && !hidden.includes("reminder") ? all.filter((one) => !one.done && dayKey(one.due_at) < today) : [];
  const listed = on(day);
  const month = shown.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const inMonth = day.slice(0, 7) === dayKey(shown).slice(0, 7);
  /** The one square Tab stops at. The arrow keys do the rest. */
  const stop = inMonth ? day : dayKey(new Date(shown.getFullYear(), shown.getMonth(), 1));
  const turn = (step: number) => setShown(new Date(shown.getFullYear(), shown.getMonth() + step, 1));
  const plain = (item: CalendarItem) => {
    const about = item.meeting?.client.id ?? item.reminder?.client?.id;
    return Boolean(highlight) && about !== highlight;
  };
  const nameOf = (item: CalendarItem) =>
    item.reminder?.title ?? (role === "therapist" && !clientId ? item.meeting!.client.display_name : item.meeting!.title);

  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    grid.current?.querySelector<HTMLElement>(`[data-day="${day}"]`)?.focus();
  }, [day]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    const next = parse(stop);
    next.setDate(next.getDate() + step);
    moved.current = true;
    setDay(dayKey(next));
    setShown(next);
  };

  return (
    <section aria-labelledby="calendar-title" className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[minmax(0,1fr)_21rem] xl:grid-rows-[auto_1fr] xl:gap-x-8">
      {top ? <div className="min-w-0 xl:col-start-2">{top}</div> : null}
      <div className="flex min-w-0 flex-col overflow-hidden rounded-panel border border-paper-line bg-white xl:sticky xl:top-6 xl:col-start-1 xl:row-span-2 xl:row-start-1 xl:h-[calc(100dvh-3rem)] xl:min-h-[44rem]">
        <div className="flex flex-wrap items-center gap-x-1 gap-y-1 px-3 py-2 sm:px-4">
          <h2 id="calendar-title" className="sr-only">
            Calendar
          </h2>
          <p aria-live="polite" className="mr-auto text-xl font-semibold">
            {month}
          </p>
          <Button
            onClick={() => {
              setDay(today);
              setShown(new Date());
            }}
          >
            Today
          </Button>
          <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => turn(-1)}>
            <CaretLeft aria-hidden size={18} />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Next month" onClick={() => turn(1)}>
            <CaretRight aria-hidden size={18} />
          </Button>
        </div>
        <table ref={grid} role="grid" aria-label={month} onKeyDown={onKeyDown} className="w-full flex-1 table-fixed border-collapse">
          <thead>
            <tr className="text-ink-2">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((name) => (
                <th key={name} scope="col" className="border-b border-paper-line pb-1.5 text-[0.8125rem] font-medium">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sixWeeks(monthWeeks(shown.getFullYear(), shown.getMonth())).map((week, index) => (
              <tr key={index} className="h-14 md:h-28 xl:h-[16.6%]">
                {week.map((date, column) => {
                  const edge = "border-t border-l border-paper-line first:border-l-0";
                  if (!date) return <td key={column} className={`${edge} bg-paper`} />;
                  const key = dayKey(date);
                  const items = on(key);
                  const chosen = key === day;
                  return (
                    <td key={column} aria-selected={chosen} aria-current={key === today ? "date" : undefined} className={`${edge} h-px p-0`}>
                      <button
                        type="button"
                        data-day={key}
                        tabIndex={key === stop ? 0 : -1}
                        onClick={() => setDay(key)}
                        className={`flex h-full min-h-14 w-full flex-col items-stretch gap-1 overflow-hidden p-1 text-left -outline-offset-2 transition-colors duration-150 ${
                          chosen ? "bg-mint/20 inset-ring-2 inset-ring-mint-deep" : "hover:bg-paper-2/60"
                        }`}
                      >
                        <span
                          aria-hidden
                          className={`flex size-6 shrink-0 items-center justify-center rounded-full text-sm tabular-nums max-md:mx-auto ${
                            key === today ? "bg-slate font-semibold text-paper" : ""
                          }`}
                        >
                          {date.getDate()}
                        </span>
                        <span className="sr-only">{fullDate(key)}.</span>
                        {items.length > 0 && (
                          <span aria-hidden className="flex flex-wrap justify-center gap-1 md:hidden">
                            {items.slice(0, PER_DAY).map((item) => (
                              <span key={item.id} className={`size-2 rounded-full ${plain(item) ? "bg-paper-line" : KINDS[item.kind].dot}`} />
                            ))}
                          </span>
                        )}
                        {items.slice(0, PER_DAY).map((item) => {
                          const { label, Icon, chip } = KINDS[item.kind];
                          return (
                            <span
                              key={item.id}
                              className={`flex items-center gap-1 rounded-sm px-1 py-0.5 text-xs leading-4 max-md:sr-only ${plain(item) ? "bg-white text-ink-2" : chip} ${
                                item.reminder?.done ? "line-through" : ""
                              }`}
                            >
                              <Icon aria-hidden size={12} weight="bold" className="shrink-0" />
                              <span className="truncate">
                                <span className="sr-only">{label}: </span>
                                {nameOf(item)}
                                <span className="tabular-nums">, {shortTime(item.at)}</span>
                              </span>
                            </span>
                          );
                        })}
                        {items.length > PER_DAY && (
                          <span className="px-1 text-xs font-medium text-ink-2 max-md:sr-only">{items.length - PER_DAY} more</span>
                        )}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="min-w-0 space-y-5 xl:col-start-2">
        <fieldset>
          <legend className="font-semibold">What the colors mean</legend>
          <div className="mt-1 flex flex-wrap gap-x-5 xl:flex-col">
            {KIND_LIST.map((kind) => {
              const { label, Icon, chip } = KINDS[kind];
              return (
                <label key={kind} className="flex min-h-11 cursor-pointer items-center gap-2.5 text-[0.9375rem] xl:min-h-9">
                  <input
                    type="checkbox"
                    checked={!hidden.includes(kind)}
                    onChange={() => setHidden(hidden.includes(kind) ? hidden.filter((one) => one !== kind) : [...hidden, kind])}
                    className="size-4 accent-mint-deep"
                  />
                  <span aria-hidden className={`inline-flex size-6 items-center justify-center rounded-sm ${chip}`}>
                    <Icon size={14} weight="bold" />
                  </span>
                  {label}
                </label>
              );
            })}
          </div>
        </fieldset>

        <section aria-labelledby="day-title" className="border-t border-paper-line pt-5">
          <h3 id="day-title" aria-live="polite" className="text-lg font-semibold">
            {day === today ? "Today, " : ""}
            {fullDate(day)}
          </h3>
          {calendar.error && !calendar.data ? (
            <div role="alert" className="mt-3 space-y-3">
              <p>Your meetings did not load. {calendar.error.message}</p>
              <Button onClick={calendar.reload}>Try again</Button>
            </div>
          ) : calendar.loading || reminders.loading ? (
            <p role="status" className="mt-3 text-ink-2">
              Loading your calendar
            </p>
          ) : listed.length + late.length ? (
            <ul className="mt-1 divide-y divide-paper-line">
              {late.map((reminder) => (
                <ReminderRow key={reminder.id} reminder={reminder} day={day} onChanged={reminders.reload} />
              ))}
              {listed.map((item) =>
                item.reminder ? (
                  <ReminderRow key={item.id} reminder={item.reminder} day={day} onChanged={reminders.reload} />
                ) : (
                  <MeetingRow key={item.id} meeting={item.meeting} role={role} onChanged={calendar.reload} />
                ),
              )}
            </ul>
          ) : (
            <p className="mt-2 text-ink-2">Nothing on this day.</p>
          )}
          {reminders.error && !reminders.data ? (
            <p role="alert" className="mt-3 text-[0.9375rem]">
              Your reminders did not load. {reminders.error.message}
            </p>
          ) : null}
          <div className="mt-3">
            {role === "therapist" && clients?.length ? (
              <ScheduleForm clients={clients} day={day > today ? day : today} onSaved={calendar.reload} />
            ) : null}
            <ReminderForm day={day > today ? day : today} clients={role === "therapist" ? clients : undefined} onSaved={reminders.reload} />
          </div>
        </section>
      </div>
    </section>
  );
}
