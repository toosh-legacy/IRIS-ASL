import { type Happened } from "./event-model";

const DOT: Record<number, string> = { 1: "bg-pleasant", 0: "bg-soft", [-1]: "bg-unpleasant" };
const STROKE: Record<number, string> = { 1: "stroke-pleasant", 0: "stroke-soft", [-1]: "stroke-unpleasant" };
const SIDE: Record<number, string> = { 1: "pleasant", 0: "both or neither", [-1]: "unpleasant" };

/** The session as what happened, in place of times. The newest is on top. `numbers` ties the rows to the clock. */
export function EventList({ events, first = 1, numbers = false }: { events: Happened[]; first?: number; numbers?: boolean }) {
  return (
    <ol aria-label="Events, the latest first">
      {events.toReversed().map((event, index) => (
        <li key={event.id} className="group relative grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2.5 pb-3.5 last:pb-0">
          <span aria-hidden className="absolute top-3 bottom-[-0.75rem] left-3 w-px -translate-x-1/2 bg-line-strong group-last:hidden" />
          <span aria-hidden className={`relative mx-auto mt-0.5 grid place-content-center rounded-full text-xs font-semibold text-ground tabular-nums ring-4 ring-ground forced-colors:bg-[CanvasText] ${DOT[event.direction]} ${numbers ? "size-5" : "mt-1.5 size-3"}`}>
            {numbers ? first + events.length - 1 - index : null}
          </span>
          <span>
            <span className="block leading-snug font-medium [overflow-wrap:anywhere]">{event.title}</span>
            <span className="block text-sm text-soft">
              {event.felt}
              <span className="sr-only">, {SIDE[event.direction]}</span>
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** What the colors mean. Only the sides that are on the clock. */
export const EventKey = ({ events }: { events: Happened[] }) => (
  <p aria-hidden className="flex flex-wrap gap-x-4 text-sm text-soft">
    {[1, -1, 0]
      .filter((side) => events.some((event) => event.direction === side))
      .map((side) => (
        <span key={side} className="flex items-center gap-1.5">
          <span className={`size-2.5 rounded-full ${DOT[side]}`} />
          {side ? (side > 0 ? "Pleasant" : "Unpleasant") : "Both or neither"}
        </span>
      ))}
  </p>
);
export { DOT, STROKE };
