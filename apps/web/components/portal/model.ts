import type { Evidence, Meeting, PatientRecord } from "@/lib/types";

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

const feelingsOf = (line: Evidence) =>
  line.items.filter(
    (item) => item.kind === "reported_feeling" && item.subject === "client" && item.time_context !== "hypothetical",
  );

export interface FeelingRow {
  value: string;
  total: number;
  /** For each meeting, in order, the lines that state this feeling. */
  cells: Evidence[][];
}
/** How often each feeling was said, by meeting. It counts words the patient confirmed, nothing else. */
export function feelingRows(meetings: Meeting[], evidence: Evidence[]): FeelingRow[] {
  const column = new Map(meetings.map((m, index) => [m.session_id, index]));
  const rows = new Map<string, FeelingRow>();
  for (const line of evidence) {
    const at = column.get(line.session_id);
    if (at === undefined || line.speaker !== "client") continue;
    for (const value of new Set(feelingsOf(line).map((item) => item.value))) {
      const row = rows.get(value) ?? { value, total: 0, cells: meetings.map(() => []) };
      row.cells[at].push(line);
      row.total++;
      rows.set(value, row);
    }
  }
  return [...rows.values()].sort((a, b) => b.total - a.total || a.value.localeCompare(b.value));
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
export function connect(records: PatientRecord[], evidence: Evidence[], limit = Infinity): Links {
  const pairs = new Map<string, { topic: string; feeling: string; count: number }>();
  for (const line of evidence) {
    if (!line.topic || line.speaker !== "client") continue;
    for (const feeling of new Set(feelingsOf(line).map((item) => item.value))) {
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
