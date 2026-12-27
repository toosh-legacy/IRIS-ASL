"use client";

import { XIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";

export type PanelName = "transcript" | "insights" | "settings";
export const panelId = (name: PanelName) => `panel-${name}`;
export const panelButtonId = (name: PanelName) => `panel-button-${name}`;

/**
 * Opens beside the picture, never over it, and does not trap the keyboard: the call goes on.
 * A closed panel stays mounted, so a half-written note or correction is still there next time.
 */
export function Panel({
  name,
  title,
  description,
  open,
  onClose,
  children,
}: {
  name: PanelName;
  title: string;
  description?: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <aside
      id={panelId(name)}
      aria-label={title}
      hidden={!open}
      className={`${open ? "flex" : "hidden"} min-h-0 min-w-0 flex-[1.2] flex-col overflow-hidden border-line bg-panel-2 transition-opacity duration-200 ease-out starting:opacity-0 max-lg:border-t lg:my-3 lg:mr-3 lg:ml-3 lg:w-[25rem] lg:flex-none lg:rounded-panel lg:border short:w-[45%] short:flex-none short:border-t-0 short:border-l tiny:h-72 tiny:flex-none`}
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-line py-1 pr-1 pl-4 sm:pl-5">
        <div className="min-w-0 flex-1 py-1.5">
          <h2 className="font-semibold">{title}</h2>
          {description && <p className="text-sm text-mist short:hidden">{description}</p>}
        </div>
        <button
          type="button"
          aria-label={`Close ${title.toLowerCase()}`}
          onClick={onClose}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-control hover:bg-current/8"
        >
          <XIcon aria-hidden size={20} />
        </button>
      </div>
      {children}
    </aside>
  );
}
