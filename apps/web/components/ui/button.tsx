import type { ButtonHTMLAttributes } from "react";

const VARIANTS = {
  primary: "bg-mint text-slate hover:bg-[#8ad8ce] border border-transparent",
  /** Primary action on the light ground. */
  solid: "bg-slate text-paper hover:bg-panel border border-transparent",
  quiet: "border border-line-strong text-current hover:bg-current/8",
  ghost: "border border-transparent text-current hover:bg-current/8",
  stop: "bg-stop text-slate hover:bg-[#ee8f85] border border-transparent",
} as const;
const SIZES = { sm: "min-h-9 px-3 text-sm", md: "min-h-11 px-4 text-[0.9375rem]", icon: "size-11" } as const;

export function buttonClass(variant: keyof typeof VARIANTS = "quiet", size: keyof typeof SIZES = "md") {
  return `inline-flex max-w-full shrink-0 items-center justify-center gap-2 rounded-control py-1.5 text-center font-medium touch-manipulation select-none transition-[scale,background-color,border-color,opacity] duration-150 ease-out active:scale-[0.97] disabled:opacity-50 disabled:active:scale-100 aria-disabled:opacity-50 ${VARIANTS[variant]} ${SIZES[size]}`;
}

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
}
export function Button({ variant, size, className = "", type = "button", ...rest }: Props) {
  return <button type={type} className={`${buttonClass(variant, size)} ${className}`} {...rest} />;
}
