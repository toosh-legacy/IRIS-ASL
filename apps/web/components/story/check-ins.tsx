import { moodOf } from "@/components/portal/moods";
import { formatDate } from "@/components/evidence/format";
import type { Meeting } from "@/lib/types";
import type { Column } from "./layout";
import { rem } from "./units";

const HEIGHT = 92;
const y = (rating: number) => HEIGHT - 14 - (rating - 1) * 16;

/** The person's own answer to "How are you today?", on the same time line as the story below it. */
export function CheckIns({ columns, meetings, width }: { columns: Column[]; meetings: Meeting[]; width: number }) {
  const rated = columns.map((column) => ({
    x: column.left + column.width / 2,
    date: column.date,
    mood: moodOf(meetings.find((meeting) => meeting.session_id === column.session)?.checkin ?? null),
  }));
  return (
    <div className="relative border-b border-paper-line" style={{ height: rem(HEIGHT) }}>
      <svg aria-hidden viewBox={`0 0 ${width} ${HEIGHT}`} className="absolute inset-0 size-full">
        {rated.slice(1).map((now, index) => {
          const before = rated[index];
          // A missing check-in is a gap, never a line drawn across it.
          return before.mood && now.mood ? (
            <line key={now.x} x1={before.x} y1={y(before.mood.rating)} x2={now.x} y2={y(now.mood.rating)} strokeWidth="2" className="stroke-mint-deep forced-colors:stroke-[CanvasText]" />
          ) : null;
        })}
      </svg>
      <ul aria-label="Check-ins">
        {rated.map(({ x, date, mood }) =>
          mood ? (
            <li key={x} className="absolute flex -translate-x-3.5 -translate-y-1/2 items-center gap-1.5 bg-white pr-1 text-xs text-ink-2" style={{ left: rem(x), top: rem(y(mood.rating)) }}>
              <mood.Icon aria-hidden size={28} weight={mood.weight} className="text-mint-deep" />
              <span className="sr-only">{formatDate(date)}: </span>
              {mood.word}
            </li>
          ) : null,
        )}
      </ul>
    </div>
  );
}
