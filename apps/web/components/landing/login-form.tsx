"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { inputClass } from "@/components/insights/page-shell";
import { useApi } from "@/components/insights/use-api";
import { DemoDoors } from "@/components/portal/demo-doors";
import { Button } from "@/components/ui/button";
import { type Identity, RequestError, api, setIdentity } from "@/lib/api";

export function LoginForm() {
  const router = useRouter();
  const config = useApi<{ demo_available: boolean }>("/config");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setProblem(null);
    try {
      const identity = await api<Identity>("/auth/login", {
        body: { email: form.get("email"), password: form.get("password") },
      });
      setIdentity(identity);
      router.push("/portal");
    } catch (cause) {
      setProblem(
        cause instanceof RequestError && cause.status !== 401
          ? cause.message
          : "That email and password do not match an account. Check both and try again.",
      );
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-6">
      <Link href="/" className="mt-3 inline-flex min-h-11 items-center self-start text-lg font-semibold">
        SignMind
      </Link>
      <div className="my-auto py-12">
        <h1 className="text-3xl font-semibold">Sign in</h1>
        <p className="mt-3 text-ink-2">The sign-in lasts for this browser tab only.</p>
        <form onSubmit={submit} className="mt-8 space-y-5">
          <label className="grid gap-1.5 font-medium">
            Email
            <input name="email" type="email" autoComplete="username" required className={`${inputClass} font-normal`} />
          </label>
          <label className="grid gap-1.5 font-medium">
            Password
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
              className={`${inputClass} font-normal`}
            />
          </label>
          {problem ? <p role="alert">{problem}</p> : null}
          <Button type="submit" variant="solid" disabled={busy} className="w-full">
            {busy ? "Signing in" : "Sign in"}
          </Button>
        </form>
        <section aria-labelledby="new-title" className="mt-10 border-t border-paper-line pt-6">
          <h2 id="new-title" className="text-xl font-semibold">
            New here?
          </h2>
          <p className="mt-2 text-ink-2">
            Patients: open the invitation link from your therapist and your account is ready. Therapists: accounts are set up by
            whoever runs this server.
          </p>
        </section>
        {config.data?.demo_available ? (
          <section aria-labelledby="demo-title" className="mt-8 border-t border-paper-line pt-6">
            <h2 id="demo-title" className="mb-4 text-xl font-semibold">
              Try the demo
            </h2>
            <DemoDoors />
          </section>
        ) : null}
      </div>
    </main>
  );
}
