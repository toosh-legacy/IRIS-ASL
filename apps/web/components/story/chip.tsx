import { Check, Question } from "@phosphor-icons/react";
import { TONE } from "@/components/portal/tone";
import type { StoryPoint } from "@/lib/types";

/** Said: filled. Suggested: dashed, with a question mark. Kept by the therapist: outlined, with a check. */
export const chipClass = (point: StoryPoint) =>
  point.origin === "said"
    ? TONE[point.direction].chip
    : `bg-white ${TONE[point.direction].edge} ${point.origin === "suggested" ? "border-dashed" : ""}`;

export function ChipLabel({ point }: { point: StoryPoint }) {
  return (
    <>
      {point.origin === "suggested" ? <Question aria-hidden size={12} weight="bold" className="shrink-0" /> : null}
      {point.origin === "accepted" ? <Check aria-hidden size={12} weight="bold" className="shrink-0" /> : null}
      <span className="truncate">{point.value}</span>
      {point.origin === "said" ? null : <span className="sr-only">, {point.origin === "suggested" ? "suggested, not said" : "added by you"}</span>}
    </>
  );
}
