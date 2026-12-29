/** What every clock is drawn from: places on a circle, and one color for each side. */

export const DOT: Record<number, string> = { 1: "bg-pleasant", 0: "bg-soft", [-1]: "bg-unpleasant" };
export const STROKE: Record<number, string> = { 1: "stroke-pleasant", 0: "stroke-soft", [-1]: "stroke-unpleasant" };

/** `turn` is a part of once around, from the top, clockwise. */
export const spot = (turn: number, radius: number) => ({ x: Math.sin(turn * 2 * Math.PI) * radius, y: -Math.cos(turn * 2 * Math.PI) * radius });
export const arc = (from: number, to: number, radius: number) => {
  const [a, b] = [spot(from, radius), spot(to, radius)];
  return `M${a.x} ${a.y}A${radius} ${radius} 0 ${to - from > 0.5 ? 1 : 0} 1 ${b.x} ${b.y}`;
};

/** What the colors mean. Only the sides that are on the clock. */
export const EventKey = ({ events }: { events: { direction: number }[] }) => (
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
