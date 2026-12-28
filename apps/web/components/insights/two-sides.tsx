import { FILL, Mark } from "./glance";

/** Names the sides of the rows below it. */
export const SidesKey = () => (
  <div aria-hidden className="flex flex-wrap justify-between gap-x-4 text-sm text-soft">
    <span className="flex items-center gap-1.5">
      <Mark direction={-1} /> Unpleasant
    </span>
    <span className="flex items-center gap-1.5">
      Pleasant <Mark direction={1} />
    </span>
  </div>
);

/** Two counts around one name: unpleasant to the left, pleasant to the right. `most` is the longest bar of the group. */
export const Sides = ({ label, unpleasant, pleasant, most }: { label: string; unpleasant: number; pleasant: number; most: number }) => (
  <span aria-hidden className="grid grid-cols-[minmax(0,1fr)_6.5rem_minmax(0,1fr)] items-center text-[0.9375rem]">
    <Bar count={unpleasant} most={most} direction={-1} />
    <span className="truncate text-center">{label}</span>
    <Bar count={pleasant} most={most} direction={1} />
  </span>
);
const Bar = ({ count, most, direction }: { count: number; most: number; direction: 1 | -1 }) => (
  <span className={`flex items-center gap-1.5 text-sm tabular-nums ${direction < 0 ? "flex-row-reverse" : ""}`}>
    <span className={`h-3.5 transition-[width] duration-200 ease-out starting:w-0! ${direction < 0 ? "rounded-l-sm" : "rounded-r-sm"} ${FILL[direction]}`} style={{ width: `${(count / Math.max(1, most)) * 75}%` }} />
    {count}
  </span>
);
