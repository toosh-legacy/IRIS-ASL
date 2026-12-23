import { formatDate } from "@/components/evidence/format";
import type { Meeting } from "@/lib/types";
import { dayKey } from "./model";

const clock = (date: Date) => date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

export function timeRange(meeting: Pick<Meeting, "starts_at" | "duration_min">) {
  const start = new Date(meeting.starts_at);
  return `${clock(start)} to ${clock(new Date(start.getTime() + meeting.duration_min * 60_000))}`;
}
export function dayName(moment: string) {
  const near = new Date();
  if (dayKey(moment) === dayKey(near)) return "Today";
  near.setDate(near.getDate() + 1);
  if (dayKey(moment) === dayKey(near)) return "Tomorrow";
  const weekday = new Date(moment).toLocaleDateString("en-GB", { weekday: "short" });
  return `${weekday} ${formatDate(moment)}`;
}
