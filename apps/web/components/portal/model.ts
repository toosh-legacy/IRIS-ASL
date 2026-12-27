import type { Evidence, Meeting, PatientRecord, Reminder, Threads } from "@/lib/types";

/** The reader's local day, as 2026-01-31. */
export function dayKey(moment: string | Date): string {
  const date = new Date(moment);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** Weeks of a month, Sunday first. Null pads the days that belong to its neighbours. */
export function monthWeeks(year: number, month: number): (Date | null)[][] {
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = Array(new Date(year, month, 1).getDay()).fill(null);
  for (let day = 1; day <= days; day++) cells.push(new Date(year, month, day));
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7));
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

const feelingsOf = (line: Evidence) =>
  line.items.filter(
    (item) => item.kind === "reported_feeling" && item.subject === "client" && item.time_context !== "hypothetical",
  );

/** Which kind each feeling word belongs to, as the server grouped them. */
export type Kinds = Map<string, { label: string; direction: number }>;
export const kindsOf = (threads: Threads | null): Kinds =>
  new Map(threads?.families.flatMap(({ label, direction, mentions }) => mentions.map((m) => [m.value, { label, direction }] as const)));

export interface FeelingRow {
  label: string;
  direction: number;
  total: number;
  /** In how many of these meetings it came up. */
  meetings: number;
  /** For each meeting, in order, the words used and the lines that state them. */
  cells: { value: string; lines: Evidence[] }[][];
}
/** The feelings said in each meeting, one row per kind. It repeats words the patient confirmed, nothing else. */
export function feelingRows(meetings: Meeting[], evidence: Evidence[], kinds: Kinds = new Map()): FeelingRow[] {
  const column = new Map(meetings.map((m, index) => [m.session_id, index]));
  const rows = new Map<string, FeelingRow>();
  for (const line of evidence) {
    const at = column.get(line.session_id);
    if (at === undefined || line.speaker !== "client") continue;
    for (const value of new Set(feelingsOf(line).map((item) => item.value))) {
      const { label, direction } = kinds.get(value) ?? { label: value, direction: 0 };
      const row = rows.get(label) ?? { label, direction, total: 0, meetings: 0, cells: meetings.map(() => []) };
      const cell = row.cells[at];
      if (!cell.length) row.meetings++;
      const word = cell.find((item) => item.value === value);
      if (word) word.lines.push(line);
      else cell.push({ value, lines: [line] });
      row.total++;
      rows.set(label, row);
    }
  }
  return [...rows.values()].sort((a, b) => b.meetings - a.meetings || b.total - a.total || a.label.localeCompare(b.label));
}

export interface Links {
  notes: PatientRecord[];
  topics: string[];
  feelings: string[];
  noteTopic: { note: string; topic: string }[];
  topicFeeling: { topic: string; feeling: string; count: number }[];
}
/**
 * Which records name a topic, and which feelings were said about it. Shared words, never a cause.
 * With a limit: the newest records and the feelings said most, which is as many as can be read.
 */
export function connect(records: PatientRecord[], evidence: Evidence[], limit = Infinity, kinds: Kinds = new Map()): Links {
  const pairs = new Map<string, { topic: string; feeling: string; count: number }>();
  for (const line of evidence) {
    if (!line.topic || line.speaker !== "client") continue;
    for (const feeling of new Set(feelingsOf(line).map((item) => kinds.get(item.value)?.label ?? item.value))) {
      const key = JSON.stringify([line.topic, feeling]);
      const pair = pairs.get(key) ?? { topic: line.topic, feeling, count: 0 };
      pair.count++;
      pairs.set(key, pair);
    }
  }
  const said = new Map<string, number>();
  for (const { feeling, count } of pairs.values()) said.set(feeling, (said.get(feeling) ?? 0) + count);
  const most = new Set([...said].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([feeling]) => feeling));
  const topicFeeling = [...pairs.values()].filter((p) => most.has(p.feeling)).sort((a, b) => b.count - a.count);
  const noteTopic = records.filter((record) => record.topics.length).slice(0, limit).flatMap((record) => record.topics.map((topic) => ({ note: record.id, topic })));
  const topics = [...new Set([...topicFeeling.map((p) => p.topic), ...noteTopic.map((p) => p.topic)])];
  const byTopic = (topic: string) => topics.indexOf(topic);
  const first = new Map(noteTopic.toReversed().map((p) => [p.note, byTopic(p.topic)]));
  return {
    // Ordering by topic keeps the lines from crossing more than they must.
    notes: records.filter((r) => first.has(r.id)).sort((a, b) => first.get(a.id)! - first.get(b.id)!),
    topics,
    feelings: [...new Set(topicFeeling.toSorted((a, b) => byTopic(a.topic) - byTopic(b.topic)).map((p) => p.feeling))],
    noteTopic,
    topicFeeling,
  };
}
