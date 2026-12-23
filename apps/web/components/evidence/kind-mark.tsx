import {
  CalendarBlank,
  ChatCircleText,
  ChatTeardropDots,
  FlagBanner,
  Hand,
  MapPin,
  Notepad,
  PersonSimpleWalk,
  Quotes,
  Tag,
} from "@phosphor-icons/react/dist/ssr";
import type { NodeKind } from "@/lib/types";
import { NODE_LABEL } from "./format";
import { shapePath } from "./graph-model";
import "./evidence.css";

export const KIND_ICON = {
  session: CalendarBlank,
  utterance: Quotes,
  topic: Tag,
  experience: MapPin,
  reported_feeling: ChatCircleText,
  reported_action: PersonSimpleWalk,
  reported_thought: ChatTeardropDots,
  reported_sensation: Hand,
  patient_goal: FlagBanner,
  clinician_observation: Notepad,
} satisfies Record<NodeKind, unknown>;

/** Small version of a node: same silhouette, same icon. */
export function KindMark({ kind }: { kind: NodeKind }) {
  const Icon = KIND_ICON[kind];
  return (
    <span
      aria-hidden
      data-kind={kind}
      className="evidence-kind relative inline-flex h-6 w-9 shrink-0 items-center justify-center text-[var(--node-text)]"
    >
      <svg viewBox="-1 -1 38 26" className="absolute inset-0 size-full">
        <path d={shapePath(kind, 36, 24)} fill="var(--node-fill)" stroke="var(--node-line)" strokeWidth={1.25} />
      </svg>
      <Icon size={14} className="relative" />
    </span>
  );
}

export function Legend({ kinds }: { kinds: NodeKind[] }) {
  return (
    <ul aria-label="Legend" className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
      {kinds.map((kind) => (
        <li key={kind} className="flex items-center gap-2">
          <KindMark kind={kind} />
          {NODE_LABEL[kind]}
        </li>
      ))}
    </ul>
  );
}
