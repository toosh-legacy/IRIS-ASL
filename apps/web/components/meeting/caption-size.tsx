import { MinusIcon, PlusIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { CAPTION_SIZES } from "./prefs";

export function CaptionSize({ size, onSize }: { size: number; onSize: (size: number) => void }) {
  const at = CAPTION_SIZES.findIndex(({ px }) => px === size);
  const step = (by: number) => onSize(CAPTION_SIZES[at + by]?.px ?? size);
  return (
    <div className="flex shrink-0 items-center" role="group" aria-label="Caption size">
      <Button variant="ghost" size="icon" aria-label="Smaller captions" disabled={at <= 0} onClick={() => step(-1)}>
        <MinusIcon aria-hidden size={18} />
      </Button>
      <span aria-hidden className="text-base font-semibold">
        Aa
      </span>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Larger captions"
        disabled={at === CAPTION_SIZES.length - 1}
        onClick={() => step(1)}
      >
        <PlusIcon aria-hidden size={18} />
      </Button>
    </div>
  );
}
