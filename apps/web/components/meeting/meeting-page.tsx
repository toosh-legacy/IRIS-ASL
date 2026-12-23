"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { NoticePage } from "@/components/ui/notice-page";
import { useIdentity } from "@/lib/session-store";
import { MeetingRoom } from "./meeting-room";
import { savePrefs, usePrefs } from "./prefs";

export function MeetingPage({ sessionId }: { sessionId: string }) {
  const identity = useIdentity();
  const prefs = usePrefs();
  const [turn, setTurn] = useState(0);

  if (identity === undefined) return <NoticePage dark busy title="Opening the session" />;
  if (identity === null)
    return (
      <NoticePage
        dark
        title="This tab isn't signed in"
        actions={
          <Link href="/" className={buttonClass("primary")}>
            Go to the start page
          </Link>
        }
      >
        <p>Each tab holds its own sign-in. Start a demo or sign in from the start page.</p>
      </NoticePage>
    );
  if (!prefs)
    return (
      <NoticePage
        dark
        title="Set up before you join"
        actions={
          <Link href={`/setup?session=${encodeURIComponent(sessionId)}`} className={buttonClass("primary")}>
            Go to setup
          </Link>
        }
      >
        <p>Check your camera and choose what you allow first. It takes a moment.</p>
      </NoticePage>
    );
  if (prefs.left === sessionId)
    return (
      <NoticePage
        dark
        title="You left the session"
        actions={
          <>
            <Button variant="primary" onClick={() => savePrefs({ ...prefs, left: undefined })}>
              Join again
            </Button>
            <Link href="/portal" className={buttonClass()}>
              Back to your home page
            </Link>
          </>
        }
      >
        <p>Your camera, microphone and captions are off. Until the session is ended, you can join it again.</p>
      </NoticePage>
    );
  return (
    <MeetingRoom
      key={turn}
      onTakeBack={() => setTurn(turn + 1)}
      sessionId={sessionId}
      identity={identity}
      prefs={prefs}
      onLeave={() => savePrefs({ ...prefs, left: sessionId })}
    />
  );
}
