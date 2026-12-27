"use client";

import { useId } from "react";

/** One row of choices. The arrow keys move between them, as in any set of radio buttons. */
export function Selector<T extends string>({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string;
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <fieldset>
      <legend className="mb-1.5 text-[0.9375rem] font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-1 rounded-control bg-paper-2 p-1">
        {options.map((option) => (
          <label
            key={option.id}
            className={`relative flex min-h-10 cursor-pointer items-center rounded-md px-3 text-[0.9375rem] transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-mint-deep ${
              option.id === value ? "bg-white font-medium shadow-sm" : "text-ink-2 hover:text-ink"
            }`}
          >
            {/* Fills the label, so a pointer or a tool that looks for this input always finds it on top. */}
            <input type="radio" name={name} className="absolute inset-0 size-full cursor-pointer opacity-0" checked={option.id === value} onChange={() => onChange(option.id)} />
            <span className="pointer-events-none">{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
