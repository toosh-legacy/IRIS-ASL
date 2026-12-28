import { moodOf } from "@/components/portal/moods";
import type { Evidence, Meeting, Story, Want } from "@/lib/types";

/** What each chart counts. Pure. Every number is a count of lines or visits, never a rating. */
export interface Visit {
  session: string;
  date: string;
  /** What this visit is remembered for. */
  title: string;
  mood: ReturnType<typeof moodOf>;
  pleasant: number;
  unpleasant: number;
}

export function visitsOf(story: Story, evidence: Evidence[], meetings: Meeting[]): Visit[] {
  const lines = new Map(evidence.map((line) => [line.utterance_id, line]));
  const checkins = new Map(meetings.map((meeting) => [meeting.session_id, meeting.checkin]));
  const visits = new Map<string, Visit>();
  for (const line of evidence) {
    if (line.speaker !== "client" || visits.has(line.session_id)) continue;
    visits.set(line.session_id, {
      session: line.session_id,
      date: line.occurred_at,
      title: "",
      mood: moodOf(checkins.get(line.session_id) ?? null),
      pleasant: 0,
      unpleasant: 0,
    });
  }
  const visit = (id: string) => visits.get(lines.get(id)?.session_id ?? "");
  for (const moment of story.moments) {
    const own = visit(moment.utterance_id);
    if (own && !own.title) own.title = moment.title;
  }
  for (const point of story.points) {
    const own = visit(point.utterance_id);
    if (!own || point.origin === "suggested") continue;
    if (point.direction === 1) own.pleasant += 1;
    if (point.direction === -1) own.unpleasant += 1;
  }
  return [...visits.values()];
}

export interface WantRow {
  want: Want;
  said: Evidence;
  met: Evidence | null;
}
export function wantRows(wants: Want[], evidence: Evidence[]): WantRow[] {
  const lines = new Map(evidence.map((line) => [line.utterance_id, line]));
  return wants.flatMap((want) => {
    const said = lines.get(want.utterance_id);
    return said ? [{ want, said, met: (want.met_by && lines.get(want.met_by)) || null }] : [];
  });
}
