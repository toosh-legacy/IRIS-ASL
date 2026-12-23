"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { NoticePage } from "@/components/ui/notice-page";
import { type Identity, type RequestError, setIdentity } from "@/lib/api";
import { useIdentity } from "@/lib/session-store";

const focusRing = "rounded-control focus-visible:outline-offset-4";

/** Header, sign-in gate and page width for the light record pages. */
export function PageShell({ title, children }: { title: string; children: (identity: Identity) => ReactNode }) {
  const identity = useIdentity();
  const router = useRouter();
  useEffect(() => {
    document.title = `${title} | SignMind`;
  }, [title]);

  if (identity === undefined) return <NoticePage title="Opening your records" busy />;
  if (!identity) return <SignInNeeded />;
  return (
    <div className="min-h-dvh">
      <a
        href="#content"
        className="sr-only z-50 bg-slate px-4 py-3 text-paper focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <header className="border-b border-paper-line">
        <div className="mx-auto flex min-h-16 max-w-[84rem] flex-wrap items-center gap-x-3 px-4 sm:gap-x-6 sm:px-8">
          <Link href="/portal" className={`inline-flex min-h-11 items-center text-lg font-semibold ${focusRing}`}>
            SignMind
          </Link>
          <nav aria-label="Main" className="flex">
            {[
              ["/portal", "Home"],
              ...(identity.user.role === "client" ? [["/history", "Your words"]] : []),
            ].map(([href, label]) => (
              <Link
                key={href}
                href={href}
                className={`inline-flex min-h-11 items-center px-2 underline-offset-4 hover:underline ${focusRing}`}
              >
                {label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <p className="hidden text-[0.9375rem] text-ink-2 sm:block">
              {identity.user.display_name}, {identity.user.role === "client" ? "patient" : "therapist"}
            </p>
            <Button
              variant="ghost"
              onClick={() => {
                setIdentity(null);
                router.push("/");
              }}
            >
              Sign out
            </Button>
          </div>
        </div>
      </header>
      <main id="content" tabIndex={-1} className="mx-auto max-w-[84rem] px-4 pt-8 pb-24 outline-none sm:px-8 sm:pt-12">
        {children(identity)}
      </main>
    </div>
  );
}

function SignInNeeded() {
  return (
    <NoticePage
      title="Sign in to see these records"
      actions={
        <>
          <Link href="/" className={buttonClass("solid")}>
            Go to the start page
          </Link>
        </>
      }
    >
      <p>Each browser tab keeps its own sign-in, so a tab you open yourself starts signed out.</p>
    </NoticePage>
  );
}

/** Load failure with a way forward. An expired token needs a new sign-in, not a retry. */
export function LoadError({ error, what, onRetry }: { error: RequestError; what: string; onRetry: () => void }) {
  const expired = error.status === 401;
  const missing = error.status === 404;
  return (
    <div role="alert" className="max-w-prose space-y-3 rounded-panel border border-paper-line bg-white p-5">
      <p className="font-semibold">
        {expired ? "Your sign-in has ended" : missing ? `${what} could not be found` : `${what} did not load`}
      </p>
      <p className="text-ink-2">
        {expired
          ? "Sign in again, or start a new fictional demo."
          : missing
            ? "It may have been deleted, or it belongs to an account you can't open. Demo records are removed after 24 hours."
            : error.message}
      </p>
      {expired ? (
        <Link href="/" className={buttonClass("solid")}>
          Sign in
        </Link>
      ) : missing ? (
        <Link href="/portal" className={buttonClass("quiet")}>
          Back to home
        </Link>
      ) : (
        <Button onClick={onRetry}>Try again</Button>
      )}
    </div>
  );
}

export function Skeleton({ rows = 3, label }: { rows?: number; label: string }) {
  return (
    <div role="status">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} aria-hidden className="space-y-3 border-t border-paper-line py-6">
          <div className="h-5 w-40 rounded-sm bg-paper-2" />
          <div className="h-5 w-full max-w-xl rounded-sm bg-paper-2" />
          <div className="h-4 w-56 rounded-sm bg-paper-2" />
        </div>
      ))}
    </div>
  );
}

export const inputClass =
  "block min-h-11 w-full rounded-control border border-[#7d8f89] bg-white px-3 text-base text-ink placeholder:text-ink-2";
