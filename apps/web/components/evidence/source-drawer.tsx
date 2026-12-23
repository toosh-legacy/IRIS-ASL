"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { X } from "@phosphor-icons/react";
import { type ReactNode, type RefObject, useRef } from "react";
import type { Evidence } from "@/lib/types";
import { EvidenceDetail } from "./evidence-detail";
import "./evidence.css";

interface Props {
  evidence: Evidence | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The session is dark, the review pages are light. */
  tone?: "dark" | "light";
  title?: string;
  /** Shown above the record. With no record, it stands in for the missing-source message. */
  intro?: ReactNode;
  /** Extra sources or actions below the main record. */
  children?: ReactNode;
  /** Takes focus on close when it is on the page, for actions that remove what opened the drawer. */
  returnFocus?: RefObject<HTMLElement | null>;
}

/**
 * Not modal on purpose: the therapist keeps sight of the signer, and can pick another source
 * without closing this one first. Escape or the close button dismisses it.
 */
export function SourceDrawer({
  evidence,
  open,
  onOpenChange,
  tone = "dark",
  title = "Source",
  intro,
  children,
  returnFocus,
}: Props) {
  const dark = tone === "dark";
  // There is no fixed trigger, so remember what had focus and give it back on close.
  const opener = useRef<Element | null>(null);
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange} modal={false}>
      <Dialog.Portal>
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={() => {
            opener.current = document.activeElement;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (returnFocus?.current) returnFocus.current.focus();
            else if (opener.current instanceof HTMLElement || opener.current instanceof SVGElement)
              opener.current.focus();
          }}
          onInteractOutside={(event) => event.preventDefault()}
          className={`source-drawer fixed inset-y-0 right-0 z-60 flex pr-[env(safe-area-inset-right)] w-full max-w-[26rem] flex-col border-l shadow-[-12px_0_32px_-16px_rgb(0_0_0/0.35)] ${
            dark ? "dark-surface border-line bg-panel-2 text-paper" : "border-paper-line bg-paper text-ink"
          }`}
        >
          <div
            className={`flex items-center justify-between border-b pt-[max(0.5rem,env(safe-area-inset-top))] pr-2 pb-2 pl-5 ${dark ? "border-line" : "border-paper-line"}`}
          >
            <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
            <Dialog.Close
              aria-label="Close source"
              className="inline-flex size-11 items-center justify-center rounded-control transition-[transform,background-color] duration-150 ease-out hover:bg-current/8 active:scale-[0.97]"
            >
              <X aria-hidden size={20} />
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            {intro}
            {evidence ? (
              <EvidenceDetail evidence={evidence} dark={dark} />
            ) : intro ? null : (
              <p className={dark ? "text-mist" : "text-ink-2"}>
                This source is no longer available. The signer may have corrected or deleted it.
              </p>
            )}
            {children}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
