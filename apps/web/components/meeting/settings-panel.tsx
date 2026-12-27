"use client";

import { ConsentEditor } from "@/components/consent/consent-editor";
import type { Role, SessionState } from "@/lib/types";
import { CaptionSize } from "./caption-size";

/** The same for both people: what you share, what they share, and how captions look. */
export function SettingsPanel({
  session,
  role,
  size,
  onSize,
  onProcessingRevoked,
  onSaved,
}: {
  session: SessionState;
  role: Role;
  size: number;
  onSize: (size: number) => void;
  onProcessingRevoked: () => void;
  onSaved: () => void;
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
      <h3 className="font-semibold">What you share</h3>
      <p className="mt-1 mb-3 text-[0.9375rem] text-mist">These are your own choices. You can change them at any time.</p>
      <ConsentEditor session={session} role={role} onProcessingRevoked={onProcessingRevoked} onSaved={onSaved} />
      <div className="mt-6 flex items-center justify-between gap-4 border-t border-line pt-3">
        <h3 className="font-semibold">Caption size</h3>
        <CaptionSize size={size} onSize={onSize} />
      </div>
    </div>
  );
}
