"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { NoticePage } from "@/components/ui/notice-page";
import { setIdentity, type Identity } from "@/lib/api";
import { clearPrefs } from "./prefs";

interface Handoff {
  type: "signmind.join";
  identity: Identity;
  path: string;
}
const isHandoff = (data: unknown): data is Handoff => {
  const value = data as Partial<Handoff> | null;
  return (
    value?.type === "signmind.join" &&
    typeof value.identity?.token === "string" &&
    typeof value.path === "string" &&
    // Our own pages only: "//host" would leave the site.
    /^\/(?![/\\])/.test(value.path)
  );
};

export function JoinHandoff() {
  const router = useRouter();
  const [alone, setAlone] = useState(false);

  useEffect(() => {
    const opener = window.opener as Window | null;
    const receive = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== opener || !isHandoff(event.data)) return;
      clearPrefs();
      setIdentity(event.data.identity);
      router.replace(event.data.path);
    };
    const timer = setTimeout(() => setAlone(true), opener ? 5_000 : 0);
    if (opener) {
      window.addEventListener("message", receive);
      opener.postMessage({ type: "signmind.join.ready" }, window.location.origin);
    }
    return () => {
      window.removeEventListener("message", receive);
      clearTimeout(timer);
    };
  }, [router]);

  if (!alone) return <NoticePage busy title="Opening your view of the session" />;
  return (
    <NoticePage
      title="Open this page from SignMind"
      actions={
        <Link href="/" className={buttonClass("solid")}>
          Go to the start page
        </Link>
      }
    >
      <p>
        This tab receives its sign-in from the tab that opened it, and no such tab answered. Start a demo, then use its
        button to open the other person&apos;s view.
      </p>
    </NoticePage>
  );
}
