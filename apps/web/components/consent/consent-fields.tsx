"use client";

import * as Switch from "@radix-ui/react-switch";
import { useId } from "react";
import type { Mode, Role, Scope } from "@/lib/types";
import { scopesFor } from "./scopes";

export type ScopeChoices = Partial<Record<Scope, boolean>>;

export function ConsentFields({
  role,
  mode,
  value,
  onChange,
  dark = false,
}: {
  role: Role;
  mode: Mode;
  value: ScopeChoices;
  onChange: (value: ScopeChoices) => void;
  dark?: boolean;
}) {
  const id = useId();
  const soft = dark ? "text-mist" : "text-ink-2";
  const line = dark ? "divide-line border-line" : "divide-paper-line border-paper-line";
  return (
    <div className={`divide-y border-y ${line}`}>
      {scopesFor(role, mode).map(({ scope, label, detail, note }) => {
        const on = value[scope] ?? false;
        return (
          <div key={scope} className="flex items-start gap-4 py-4">
            <div className="min-w-0 flex-1">
              <label htmlFor={`${id}-${scope}`} className="font-medium">
                {label}
              </label>
              <span className={`ml-2 text-sm ${soft}`} id={`${id}-${scope}-note`}>
                {note}
              </span>
              <p id={`${id}-${scope}-detail`} className={`mt-1 text-[0.9375rem] leading-normal ${soft}`}>
                {detail}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span aria-hidden className={`w-7 text-right text-sm font-medium ${on ? "" : soft}`}>
                {on ? "On" : "Off"}
              </span>
              <Switch.Root
                id={`${id}-${scope}`}
                checked={on}
                onCheckedChange={(checked) => onChange({ ...value, [scope]: checked })}
                aria-describedby={`${id}-${scope}-note ${id}-${scope}-detail`}
                className="group flex h-11 w-14 touch-manipulation items-center justify-center"
              >
                <span
                  className={`flex h-7 w-12 items-center rounded-full border transition-[background-color,border-color] duration-150 ${
                    dark
                      ? "border-line-strong bg-slate group-data-[state=checked]:border-mint group-data-[state=checked]:bg-mint"
                      : "border-ink-2 bg-paper group-data-[state=checked]:border-mint-deep group-data-[state=checked]:bg-mint-deep"
                  }`}
                >
                  <Switch.Thumb
                    className={`ml-1 block size-5 rounded-full transition-[translate,background-color] duration-150 ease-out data-[state=checked]:translate-x-[1.125rem] ${
                      dark ? "bg-mist data-[state=checked]:bg-slate" : "bg-ink-2 data-[state=checked]:bg-paper"
                    }`}
                  />
                </span>
              </Switch.Root>
            </div>
          </div>
        );
      })}
      <div className="py-4">
        <p className="font-medium">
          Keep source clips <span className={`ml-2 text-sm font-normal ${soft}`}>Not available in this build</span>
        </p>
        <p className={`mt-1 text-[0.9375rem] leading-normal ${soft}`}>
          No video or sound is recorded, so there is nothing to turn on.
        </p>
      </div>
    </div>
  );
}
