"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { XIcon } from "@phosphor-icons/react";
import { useRef } from "react";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** One line under the title. */
  description?: string;
  /** `side` slides from the right edge; `center` is a short decision. */
  place?: "side" | "center";
  /** The content brings its own side padding. */
  flush?: boolean;
  /** For pages on the light ground. The call is dark. */
  light?: boolean;
  children: React.ReactNode;
}

export function Sheet({ open, onOpenChange, title, description, place = "side", flush = false, light = false, children }: Props) {
  // There is no Dialog.Trigger here, so closing has to hand focus back to whatever opened it.
  const opener = useRef<Element | null>(null);
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/55 transition-opacity duration-200 ease-out starting:opacity-0" />
        <Dialog.Content
          onOpenAutoFocus={() => {
            opener.current = document.activeElement;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (opener.current instanceof HTMLElement) opener.current.focus();
          }}
          {...(description ? {} : { "aria-describedby": undefined })}
          className={`fixed z-50 flex flex-col transition-[translate,scale,opacity] ${
            light ? "bg-paper text-ink" : "dark-surface bg-panel text-paper"
          } ${
            place === "side"
              ? "inset-y-0 right-0 w-full max-w-[26rem] pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] border-l border-line duration-[280ms] ease-drawer starting:translate-x-full"
              : "top-1/2 left-1/2 max-h-[85dvh] w-[min(26rem,calc(100vw-2rem))] -translate-1/2 rounded-panel border border-line duration-200 ease-out starting:scale-95 starting:opacity-0"
          }`}
        >
          <div className="flex items-start gap-2 py-3 pr-2 pl-5">
            <div className="min-w-0 flex-1 py-2">
              <Dialog.Title className="text-lg leading-tight font-semibold">{title}</Dialog.Title>
              {description && (
                <Dialog.Description className={`mt-1 text-[0.9375rem] ${light ? "text-ink-2" : "text-mist"}`}>{description}</Dialog.Description>
              )}
            </div>
            <Dialog.Close
              aria-label={`Close ${title.toLowerCase()}`}
              className="inline-flex size-11 items-center justify-center rounded-control hover:bg-current/8"
            >
              <XIcon aria-hidden size={20} />
            </Dialog.Close>
          </div>
          <div
            className={`min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[max(1.25rem,env(safe-area-inset-bottom))] ${flush ? "" : "px-5"}`}
          >
            {children}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
