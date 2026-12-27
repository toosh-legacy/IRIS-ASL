import type { Lens } from "@/lib/types";
import { DataTable } from "./data-table";
import type { Axis } from "./visits";

const SIZE = { width: 620, height: 420 };
const RADIUS = 140;
const MIDDLE = { x: SIZE.width / 2, y: SIZE.height / 2 };
const NOW = "#17655c";

/** The parts of one lens around a circle: the first visits against the last ones. */
export function Radar({ lens, each, axes }: { lens: Lens; each: number; axes: Axis[] }) {
  if (!each)
    return (
      <p role="region" aria-label="Story graph" className="rounded-panel border border-paper-line bg-white p-6 text-ink-2">
        The radar compares earlier visits with recent ones, so it needs at least two visits.
      </p>
    );
  const place = (index: number, share: number) => {
    const angle = (index / axes.length) * 2 * Math.PI - Math.PI / 2;
    return { x: MIDDLE.x + Math.cos(angle) * RADIUS * share, y: MIDDLE.y + Math.sin(angle) * RADIUS * share };
  };
  const ring = (share: (axis: Axis) => number) =>
    axes.map((axis, index) => place(index, share(axis))).map(({ x, y }) => `${x},${y}`).join(" ");
  const visits = each === 1 ? "visit" : "visits";
  return (
    <div>
      <ul aria-label="Shapes" className="mb-2 flex flex-wrap gap-x-5 gap-y-1 text-[0.9375rem]">
        <li className="flex items-center gap-2">
          <span aria-hidden className="w-5 border-t-2 border-dashed border-line-strong" />
          First {each} {visits}
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="h-0.5 w-5" style={{ background: NOW }} />
          Last {each} {visits}
        </li>
      </ul>
      <div role="region" aria-label="Story graph" tabIndex={0} className="overflow-x-auto rounded-panel border border-paper-line bg-white">
        <svg viewBox={`0 0 ${SIZE.width} ${SIZE.height}`} aria-hidden className="mx-auto block w-full max-w-[44rem] min-w-[32rem]">
          {[1 / 3, 2 / 3, 1].map((share) => (
            <polygon key={share} points={ring(() => share)} fill="none" className="stroke-paper-line" />
          ))}
          {axes.map((axis, index) => {
            const end = place(index, 1);
            return <line key={axis.part} x1={MIDDLE.x} y1={MIDDLE.y} x2={end.x} y2={end.y} className="stroke-paper-line" />;
          })}
          <polygon points={ring((axis) => axis.earlier / each)} strokeWidth="2" strokeDasharray="6 5" strokeLinejoin="round" className="fill-line-strong/10 stroke-line-strong" />
          <polygon points={ring((axis) => axis.recent / each)} fill={NOW} fillOpacity="0.14" stroke={NOW} strokeWidth="2" strokeLinejoin="round" />
          {axes.map((axis, index) => {
            const before = place(index, axis.earlier / each);
            const now = place(index, axis.recent / each);
            const label = place(index, 1.12);
            const anchor = Math.abs(label.x - MIDDLE.x) < 8 ? "middle" : label.x > MIDDLE.x ? "start" : "end";
            const down = label.y < MIDDLE.y - RADIUS ? -14 : 0;
            return (
              <g key={axis.part}>
                <circle cx={before.x} cy={before.y} r="4" strokeWidth="2" className="fill-line-strong stroke-white" />
                <circle cx={now.x} cy={now.y} r="5" fill={NOW} strokeWidth="2" className="stroke-white" />
                <text x={label.x} y={label.y + down} textAnchor={anchor} className="fill-ink text-[15px] font-medium">
                  {axis.part}
                </text>
                <text x={label.x} y={label.y + down + 18} textAnchor={anchor} className="fill-ink-2 text-[14px]">
                  {axis.earlier}, then {axis.recent}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <DataTable head={[lens.label, `First ${each} ${visits}`, `Last ${each} ${visits}`]} rows={axes.map((axis) => [axis.part, axis.earlier, axis.recent])} />
    </div>
  );
}
