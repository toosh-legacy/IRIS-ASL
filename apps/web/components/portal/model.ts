import type { Meeting, PatientRecord, Reminder, Threads } from "@/lib/types";

/** The reader's local day, as 2026-01-31. */
export function dayKey(moment: string | Date): string {
  const date = new Date(moment);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** Six whole weeks that hold a month, Sunday first, so every month is the same height. */
export function monthWeeks(year: number, month: number): Date[][] {
  const first = 1 - new Date(year, month, 1).getDay();
  return Array.from({ length: 6 }, (_, week) => Array.from({ length: 7 }, (_, day) => new Date(year, month, first + week * 7 + day)));
}

export const isAhead = (meeting: Meeting) => meeting.status === "open" || meeting.status === "upcoming";

/** The one to show first: a room that is open now, else the next one planned. */
export function nextMeeting(meetings: Meeting[]): Meeting | null {
  const ahead = meetings.filter(isAhead);
  return ahead.findLast((m) => m.joinable) ?? ahead[0] ?? null;
}

/** What a colour on the calendar means. */
export type CalendarKind = "open" | "planned" | "past" | "reminder" | "off";
export type CalendarItem = { id: string; kind: CalendarKind; at: string } & (
  | { meeting: Meeting; reminder?: undefined }
  | { reminder: Reminder; meeting?: undefined }
);
const KIND_OF: Record<Meeting["status"], CalendarKind> = {
  open: "open",
  upcoming: "planned",
  ended: "past",
  missed: "off",
  cancelled: "off",
};
/** Everything on each day, in the order it happens. */
export function calendarDays(meetings: Meeting[], reminders: Reminder[]): Map<string, CalendarItem[]> {
  const items: CalendarItem[] = [
    ...meetings.map((meeting) => ({ id: meeting.id, kind: KIND_OF[meeting.status], at: meeting.starts_at, meeting })),
    ...reminders.map((reminder) => ({ id: reminder.id, kind: "reminder" as const, at: reminder.due_at, reminder })),
  ];
  items.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const days = new Map<string, CalendarItem[]>();
  for (const item of items) days.set(dayKey(item.at), [...(days.get(dayKey(item.at)) ?? []), item]);
  return days;
}

export interface SharedGroup {
  id: string;
  /** Null when it was shared on its own, not with a meeting. */
  meeting: string | null;
  /** When the meeting was, or when the records were shared. */
  at: string;
  records: PatientRecord[];
}
/** What a patient was given: by the meeting it belongs to, else by the day it was shared. Newest first. */
export function sharedGroups(records: PatientRecord[], meetings: Meeting[]): SharedGroup[] {
  const groups = new Map<string, SharedGroup>();
  for (const record of records) {
    const at = record.published_at ?? record.created_at;
    const meeting = meetings.find((one) => one.id === record.meeting_id);
    const id = record.meeting_id ?? dayKey(at);
    const group = groups.get(id) ?? { id, meeting: record.meeting_title, at: meeting?.starts_at ?? at, records: [] };
    group.records.push(record);
    groups.set(id, group);
  }
  return [...groups.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/** Which kind each feeling word belongs to, as the server grouped them. */
export type Kinds = Map<string, { label: string; direction: number }>;
export const kindsOf = (threads: Threads | null): Kinds =>
  new Map(threads?.families.flatMap(({ label, direction, mentions }) => mentions.map((m) => [m.value, { label, direction }] as const)));
