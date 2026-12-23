import type { ReactNode } from "react";

/** A whole-page state: loading, refused, left, ended. */
export function NoticePage({
  title,
  children,
  actions,
  dark = false,
  busy = false,
}: {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  dark?: boolean;
  busy?: boolean;
}) {
  return (
    <main
      aria-busy={busy}
      className={`flex min-h-dvh flex-col justify-center px-6 py-12 ${dark ? "dark-surface bg-slate text-paper" : "bg-paper text-ink"}`}
    >
      <div className="mx-auto w-full max-w-md" role={busy ? "status" : undefined}>
        <h1 className="text-2xl font-semibold">{title}</h1>
        {children && (
          <div className={`mt-3 space-y-3 leading-relaxed ${dark ? "text-mist" : "text-ink-2"}`}>{children}</div>
        )}
        {actions && <div className="mt-6 flex flex-wrap gap-3">{actions}</div>}
      </div>
    </main>
  );
}
