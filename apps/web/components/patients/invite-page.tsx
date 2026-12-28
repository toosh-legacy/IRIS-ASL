"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { inputClass } from "@/components/ui/page-shell";
import { Button, buttonClass } from "@/components/ui/button";
import { NoticePage } from "@/components/ui/notice-page";
import { type Identity, RequestError, api } from "@/lib/api";
import type { InviteOffer } from "@/lib/types";
import { signIn } from "@/components/demo/demo";

const failure = (cause: unknown) =>
  cause instanceof RequestError ? cause : new RequestError("unknown", "Something went wrong. Try again.", 0);

export function InvitePage() {
  const router = useRouter();
  const [code, setCode] = useState<string | null>(null);
  const [offer, setOffer] = useState<InviteOffer | null>(null);
  const [refused, setRefused] = useState<RequestError | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    const given = window.location.hash.slice(1);
    api<InviteOffer>("/invites/look", { body: { code: given }, signal: abort.signal }).then(
      (found) => {
        setCode(given);
        setOffer(found);
      },
      (cause) => {
        if (!abort.signal.aborted) setRefused(failure(cause));
      },
    );
    return () => abort.abort();
  }, [attempt]);

  if (refused) {
    const temporary = refused.status === 0 || refused.status === 429 || refused.status >= 500;
    return (
      <NoticePage
        title={temporary ? "The invitation didn't load" : "This invitation doesn't work"}
        actions={
          temporary ? (
            <Button
              variant="solid"
              onClick={() => {
                setRefused(null);
                setAttempt(attempt + 1);
              }}
            >
              Try again
            </Button>
          ) : (
            <Link href="/" className={buttonClass("solid")}>
              Go to the start page
            </Link>
          )
        }
      >
        <p role="alert">
          {temporary
            ? refused.message
            : "It has been used, replaced or has expired, or part of the link is missing. Ask your therapist for a new one."}
        </p>
      </NoticePage>
    );
  }
  if (!offer) return <NoticePage busy title="Opening your invitation" />;

  async function accept(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setProblem(null);
    try {
      const account = offer!.needs_password ? { email: form.get("email"), password: form.get("password") } : {};
      signIn(await api<Identity>("/invites/accept", { body: { code, ...account } }));
      router.replace("/portal");
    } catch (cause) {
      setProblem(failure(cause).message);
      setBusy(false);
    }
  }
  const field = `${inputClass} font-normal`;
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-5 py-12">
      <h1 className="text-3xl font-semibold [overflow-wrap:anywhere]">Hello, {offer.display_name}</h1>
      <p className="mt-3 text-lg text-ink-2">
        {offer.therapist_name} invited you to SignMind. You can join your calls here and read what they share with you.
      </p>
      <form onSubmit={accept} className="mt-8 space-y-4">
        {offer.needs_password ? (
          <>
            <label className="grid gap-1.5 font-medium">
              Your email
              <input name="email" type="email" autoComplete="username" required maxLength={254} className={field} />
            </label>
            <label className="grid gap-1.5 font-medium">
              Choose a password
              <input
                name="password"
                type="password"
                autoComplete="new-password"
                required
                minLength={10}
                maxLength={200}
                aria-describedby="password-help"
                className={field}
              />
            </label>
            <p id="password-help" className="text-[0.9375rem] text-ink-2">
              At least 10 characters.
            </p>
          </>
        ) : (
          <p className="text-ink-2">This is the fictional demo, so there is no password to choose.</p>
        )}
        <Button type="submit" variant="solid" disabled={busy} className="w-full">
          {busy ? "Opening" : offer.needs_password ? "Create my sign-in" : `Continue as ${offer.display_name}`}
        </Button>
        {problem ? <p role="alert">{problem}</p> : null}
      </form>
      <p className="mt-6 text-[0.9375rem] text-ink-2">
        Not {offer.display_name}? Close this page and tell {offer.therapist_name}.
      </p>
    </main>
  );
}
