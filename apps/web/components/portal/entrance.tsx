"use client";

import { ChalkboardTeacher, HandWaving, type Icon } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { inputClass } from "@/components/insights/page-shell";
import { useApi } from "@/components/insights/use-api";
import { Button } from "@/components/ui/button";
import { type Identity, RequestError, api } from "@/lib/api";
import type { Mode, Role } from "@/lib/types";
import { enterDemo, signIn } from "./demo";

const DOORS: { role: Role; title: string; text: string; demo: string; Icon: Icon }[] = [
  {
    role: "client",
    title: "I'm a patient",
    text: "Join your calls and read what your therapist has shared.",
    demo: "Jordan Vale",
    Icon: HandWaving,
  },
  {
    role: "therapist",
    title: "I'm a therapist",
    text: "See your patients, their history and your meetings.",
    demo: "Dr. Mara Ellison",
    Icon: ChalkboardTeacher,
  },
];

export function Entrance() {
  const router = useRouter();
  const config = useApi<{ demo_available: boolean; mode: Mode }>("/config");
  const [role, setRole] = useState<Role>("client");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const door = DOORS.find((item) => item.role === role)!;

  async function enter(open: () => Promise<void>, refused: string) {
    setBusy(true);
    setProblem(null);
    try {
      await open();
      router.push("/portal");
    } catch (cause) {
      setProblem(cause instanceof RequestError && cause.status !== 401 ? cause.message : refused);
      setBusy(false);
    }
  }
  const demo = (fresh: boolean) => enter(() => enterDemo(role, fresh), "The demo did not open. Try again.");
  const account = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void enter(async () => {
      const body = { email: form.get("email"), password: form.get("password") };
      signIn(await api<Identity>("/auth/login", { body }));
    }, "That email and password do not match an account. Check both and try again.");
  };

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex min-h-18 w-full max-w-3xl items-center justify-between px-5">
        <p className="text-xl font-semibold">SignMind</p>
        <Link href="/about" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">
          How it works
        </Link>
      </header>
      <main className="mx-auto my-auto w-full max-w-3xl px-5 pt-6 pb-16">
        <h1 className="text-4xl leading-tight font-semibold tracking-[-0.02em]">Who is coming in?</h1>
        <p className="mt-3 max-w-prose text-lg text-ink-2">Video calls where ASL becomes captions both people can read, and one place for the notes that follow.</p>

        <fieldset className="mt-8 grid gap-4 sm:grid-cols-2">
          <legend className="sr-only">Choose your portal</legend>
          {DOORS.map(({ role: value, title, text, Icon }) => (
            <label
              key={value}
              className={`flex cursor-pointer touch-manipulation flex-col gap-4 rounded-panel border-2 p-5 transition-[background-color,border-color] duration-150 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-mint-deep sm:p-6 ${
                role === value ? "border-mint-deep bg-mint/20" : "border-paper-line bg-white hover:border-ink-2"
              }`}
            >
              <span className="flex items-center justify-between">
                <Icon aria-hidden size={36} />
                <input
                  type="radio"
                  name="door"
                  checked={role === value}
                  onChange={() => {
                    setRole(value);
                    setProblem(null);
                  }}
                  className="size-5 accent-mint-deep outline-none"
                />
              </span>
              <span>
                <span className="block text-xl font-semibold">{title}</span>
                <span className="mt-1 block text-ink-2">{text}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <div className="mt-6">
          {config.error ? (
            <div role="alert" className="space-y-3">
              <p>{config.error.message}</p>
              <Button onClick={config.reload}>Check again</Button>
            </div>
          ) : !config.data ? (
            <p role="status" className="text-ink-2">
              Checking the server
            </p>
          ) : config.data.demo_available ? (
            <div className="space-y-3">
              <Button variant="solid" disabled={busy} onClick={() => demo(false)} className="w-full text-base sm:w-auto">
                {busy ? "Opening" : `Enter as ${door.demo}`}
              </Button>
              <p className="max-w-prose text-ink-2">
                Everyone here is fictional, and this is not for clinical use.
                {config.data.mode === "fixture" ? " The captions are simulated from a written script." : null} To see both sides, open this page in a
                second tab and choose the other person.
              </p>
              <p className="-ml-4 flex flex-wrap">
                <Button variant="ghost" className="shrink! text-left whitespace-normal!" disabled={busy} onClick={() => demo(true)}>
                  Start over with a fresh demo
                </Button>
                <Link href="/login" className="inline-flex min-h-11 items-center px-4 text-[0.9375rem] font-medium underline-offset-4 hover:underline">
                  Sign in with an account
                </Link>
              </p>
            </div>
          ) : (
            <form onSubmit={account} className="max-w-md space-y-4">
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
              <Button type="submit" variant="solid" disabled={busy} className="w-full">
                {busy ? "Signing in" : `Sign in to the ${role === "client" ? "patient" : "therapist"} portal`}
              </Button>
            </form>
          )}
          {problem ? (
            <p role="alert" className="mt-3">
              {problem}
            </p>
          ) : null}
        </div>
      </main>
    </div>
  );
}
