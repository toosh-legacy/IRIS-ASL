"use client";

import { CalendarBlank, ChatText, FolderOpen, House, SignOut, UsersThree, type Icon } from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { NoticePage } from "@/components/ui/notice-page";
import { type Identity, type RequestError, setIdentity } from "@/lib/api";
import { useIdentity } from "@/lib/session-store";
import type { Role } from "@/lib/types";

const focusRing = "rounded-control focus-visible:outline-offset-4";

/** The parts of the app, in the order they are needed. */
const MENU: Record<Role, { href: string; label: string; Icon: Icon }[]> = {
  therapist: [
    { href: "/portal", label: "Calendar", Icon: CalendarBlank },
    { href: "/portal/patients", label: "People", Icon: UsersThree },
  ],
  client: [
    { href: "/portal", label: "Home", Icon: House },
    { href: "/portal/shared", label: "Shared with you", Icon: FolderOpen },
    { href: "/history", label: "Your words", Icon: ChatText },
  ],
};

/** Menu, sign-in gate and page width for the light record pages. */
export function PageShell({ title, children }: { title: string; children: (identity: Identity) => ReactNode }) {
  const identity = useIdentity();
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    document.title = `${title} | SignMind`;
  }, [title]);

  if (identity === undefined) return <NoticePage title="Opening your records" busy />;
  if (!identity) return <SignInNeeded />;
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[14rem_minmax(0,1fr)]">
      <a
        href="#content"
        className="sr-only z-50 bg-slate px-4 py-3 text-paper focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      {/* Down the side on a computer, across the top on a phone. */}
      <header className="flex flex-wrap items-center gap-x-3 border-b border-paper-line px-4 pt-1 sm:px-6 lg:sticky lg:top-0 lg:z-10 lg:h-dvh lg:flex-col lg:flex-nowrap lg:items-stretch lg:overflow-y-auto lg:border-r lg:border-b-0 lg:px-3 lg:py-5">
        <Link href="/portal" className={`inline-flex min-h-11 items-center text-lg font-semibold lg:px-3 ${focusRing}`}>
          SignMind
        </Link>
        <nav aria-label="Main" className="max-lg:order-last max-lg:w-full max-lg:pb-1 lg:mt-4">
          <ul className="flex flex-wrap gap-1 max-lg:-mx-2 lg:flex-col">
            {MENU[identity.user.role].map(({ href, label, Icon }) => {
              const here = href === "/portal" ? path === href : path.startsWith(href);
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={here ? "page" : undefined}
                    className={`flex min-h-11 items-center gap-2.5 px-2 font-medium transition-colors duration-150 sm:px-3 ${focusRing} ${
                      here ? "bg-mint/35" : "text-ink-2 hover:bg-paper-2 hover:text-ink"
                    }`}
                  >
                    <Icon aria-hidden size={20} className="max-sm:hidden" />
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="ml-auto flex items-center gap-1 lg:mt-auto lg:ml-0 lg:flex-col lg:items-stretch">
          <p className="hidden text-[0.9375rem] sm:block lg:px-3">
            <span className="font-medium lg:block">{identity.user.display_name}</span>
            <span className="text-ink-2 max-lg:before:content-[',_']">{identity.user.role === "client" ? "Patient" : "Therapist"}</span>
          </p>
          <Button
            variant="ghost"
            className="lg:justify-start lg:px-3"
            onClick={() => {
              setIdentity(null);
              router.push("/");
            }}
          >
            <SignOut aria-hidden size={20} className="max-lg:hidden" />
            Sign out
          </Button>
        </div>
      </header>
      <main id="content" tabIndex={-1} className="mx-auto w-full max-w-[84rem] min-w-0 px-4 pt-6 pb-24 outline-none sm:px-8 sm:pt-8">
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
