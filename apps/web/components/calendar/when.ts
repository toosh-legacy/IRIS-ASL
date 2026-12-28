import { formatDate } from "@/lib/format";
import type { Meeting } from "@/lib/types";
import { dayKey } from "@/components/portal/model";

const clock = (date: Date) => date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

export function timeRange(meeting: Pick<Meeting, "starts_at" | "duration_min">) {
  const start = new Date(meeting.starts_at);
  return `${clock(start)} to ${clock(new Date(start.getTime() + meeting.duration_min * 60_000))}`;
}
/** As short as a calendar square needs: 9 AM, 9:30 AM. */
export function shortTime(moment: string) {
  const date = new Date(moment);
  return date.toLocaleTimeString([], { hour: "numeric", minute: date.getMinutes() ? "2-digit" : undefined });
}
export const timeOf = (moment: string) => clock(new Date(moment));
export function dayName(moment: string) {
  const near = new Date();
  if (dayKey(moment) === dayKey(near)) return "Today";
  near.setDate(near.getDate() + 1);
  if (dayKey(moment) === dayKey(near)) return "Tomorrow";
  const weekday = new Date(moment).toLocaleDateString("en-GB", { weekday: "short" });
  return `${weekday} ${formatDate(moment)}`;
}
