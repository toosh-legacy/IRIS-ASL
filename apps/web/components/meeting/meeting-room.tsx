"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ConsentSheet } from "@/components/consent/consent-sheet";
import { hasScope } from "@/components/consent/scopes";
import { transcriptToEvidence } from "@/components/evidence/format";
import { SourceDrawer } from "@/components/evidence/source-drawer";
import { InsightsSidebar } from "@/components/insights/insights-sidebar";
import { useApi, useMediaQuery } from "@/components/insights/use-api";
import { Button, buttonClass } from "@/components/ui/button";
import { NoticePage } from "@/components/ui/notice-page";
import { Sheet } from "@/components/ui/sheet";
import { api, RequestError, type Identity } from "@/lib/api";
import type { SessionView } from "@/lib/session-store";
import type { Graph, SessionState, Transcript } from "@/lib/types";
import { Controls } from "./controls";
import { MeetingHeader } from "./meeting-header";
import { savePrefs, type Prefs } from "./prefs";
import { captionStatus, isProcessing, personOf } from "./status";
import type { LineHandlers } from "./transcript-line";
import { StatusDetail, TranscriptPanel } from "./transcript-panel";
import { useMeeting } from "./use-meeting";
import { VideoStage } from "./video-stage";

const DOUBLE_CLICK_MS = 600;
const messageOf = (error: unknown, fallback: string) =>
  error instanceof RequestError && error.message ? error.message : fallback;

export function MeetingRoom({
  sessionId,
  identity,
  prefs,
  onLeave,
  onTakeBack,
}: {
  sessionId: string;
  identity: Identity;
  prefs: Prefs;
  onLeave: () => void;
  /** Start again here after another tab took the call. */
  onTakeBack: () => void;
}) {
  const router = useRouter();
  const { role } = identity.user;
  const therapist = role === "therapist";
  const meeting = useMeeting(sessionId, identity, prefs);
  const { store, media, recognition, socket, local, captions } = meeting;
  const { session, transcripts } = socket.view;
  const wide = useMediaQuery("(min-width: 1024px)");
  const [shown, setShown] = useState(true);
  const [quiet, setQuiet] = useState(false);
  const [panel, setPanel] = useState<"consent" | "insights" | "leave" | null>(null);
  const [stopping, setStopping] = useState(false);
  const [justStarted, setJustStarted] = useState(false);
  const [source, setSource] = useState<string | null>(null);

  if (socket.refusal === "elsewhere")
    return (
      <NoticePage
        dark
        title="This call is open in another tab"
        actions={
          <>
            <Button variant="primary" onClick={onTakeBack}>
              Use it here
            </Button>
            <Link href="/portal" className={buttonClass()}>
              Back to your home page
            </Link>
          </>
        }
      >
        <p>Your camera and microphone are off in this tab. Only one tab at a time can hold your side of the call.</p>
      </NoticePage>
    );
  if (socket.refusal)
    return (
      <NoticePage
        dark
        title={socket.refusal === "auth" ? "Your sign-in has expired" : "You can't open this session"}
        actions={
          <Link href="/" className={buttonClass("primary")}>
            Go to the start page
          </Link>
        }
      >
        <p>
          {socket.refusal === "auth"
            ? "Sign in again, or start a new demo."
            : socket.refusal === "origin"
              ? "The SignMind server doesn't accept connections from this address. Check FRONTEND_ORIGIN."
              : "It may have been removed, or it belongs to someone else."}
        </p>
      </NoticePage>
    );
  if (!session)
    return (
      <NoticePage dark busy title="Joining the session">
        <p>If this takes more than a few seconds, check that the SignMind server is running.</p>
      </NoticePage>
    );
  if (session.state === "ended")
    return (
      <NoticePage
        dark
        title="The session has ended"
        actions={
          therapist ? (
            <Link href={`/review/${sessionId}`} className={buttonClass("primary")}>
              Review the session
            </Link>
          ) : (
            <>
              <Link href={`/review/${sessionId}`} className={buttonClass("primary")}>
                Check your lines
              </Link>
              <Link href="/portal" className={buttonClass()}>
                Back to your home page
              </Link>
            </>
          )
        }
      >
        <p>
          Cameras, microphones and captions are off. Only lines that were confirmed and allowed to be saved are kept.
          {therapist ? null : " You can still confirm or correct the others for a short time."}
        </p>
      </NoticePage>
    );

  const orphaned =
    session.mode === "live" && session.streams[role].state === "active" && captions.phase === "idle" && !stopping;
  const status = captionStatus(session, role, captions, orphaned);
  const hold = session.processing_hold;
  const heldByOther = hold !== null && hold.role !== role;
  const ownBusy =
    ["active", "starting"].includes(session.streams[role].state) ||
    !["idle", "failed"].includes(captions.phase);

  const start = () => {
    if (!hasScope(session, role, "live_processing")) {
      setPanel("consent");
      return;
    }
    // Stop appears where Start was, so the second half of a double-click would lock everyone out.
    setJustStarted(true);
    setTimeout(() => setJustStarted(false), DOUBLE_CLICK_MS);
    void recognition.start();
  };
  const stop = async () => {
    setStopping(true);
    try {
      store.applySession(await recognition.halt());
    } catch (error) {
      toast.error(
        `This browser stopped sending, but the server didn't confirm. ${messageOf(error, "Press Stop processing again.")}`,
      );
    }
    setStopping(false);
  };
  const end = async () => {
    try {
      await api<SessionState>(`/sessions/${sessionId}/end`, { body: {} });
      router.push(`/review/${sessionId}`);
    } catch (error) {
      toast.error(messageOf(error, "The session didn't end. Try again."));
    }
  };

  const patch = async (line: Transcript, action: string, text?: string) => {
    try {
      store.apply(
        await api<Transcript>(`/utterances/${line.utterance_id}`, {
          method: "PATCH",
          body: { action, expected_revision: line.revision, ...(text === undefined ? {} : { text }) },
        }),
      );
      return true;
    } catch (error) {
      toast.error(
        error instanceof RequestError && error.code === "stale_revision"
          ? "That line changed just now. Read it again, then choose."
          : messageOf(error, "That didn't go through. Try again."),
      );
      return false;
    }
  };
  const handlers: LineHandlers = {
    correct: (line, text) => patch(line, "correct", text),
    act: async (line, action) => {
      if (action !== "delete") return patch(line, action);
      try {
        await api(`/utterances/${line.utterance_id}`, { method: "DELETE" });
        store.remove(line.utterance_id);
        return true;
      } catch (error) {
        toast.error(messageOf(error, "The line wasn't deleted. Try again."));
        return false;
      }
    },
  };

  // Quiet mode clears the sidebar. On a narrow screen the insights are already out of sight.
  const insights = therapist && !(quiet && wide) && (
    <InsightsSidebar
      session={session}
      transcripts={transcripts}
      contexts={socket.view.contexts}
      retrieval={socket.view.retrieval}
      graphVersion={socket.view.graphVersion}
      onOpenSource={setSource}
    />
  );

  return (
    <div className="dark-surface meeting-shell flex h-dvh flex-col overflow-hidden bg-slate pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] text-paper tiny:h-auto tiny:min-h-dvh tiny:overflow-visible">
      <MeetingHeader
        session={session}
        role={role}
        connection={socket.connection}
        status={status}
        onConsent={() => setPanel("consent")}
      />
      {socket.connection !== "open" && (
        <p role="status" className="shrink-0 bg-amber px-4 py-2 text-[0.9375rem] font-medium text-slate sm:px-5">
          Connection to SignMind lost. Trying again. New captions won&apos;t show until it&apos;s back.
        </p>
      )}
      <div className={`grid min-h-0 flex-1 ${insights && wide ? "grid-cols-[minmax(0,68fr)_minmax(0,32fr)]" : "grid-cols-[minmax(0,1fr)]"}`}>
        <main
          className={`grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] ${
            shown
              ? "grid-rows-[minmax(0,1fr)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1.35fr)_minmax(0,1fr)] short:grid-cols-2 short:grid-rows-[minmax(0,1fr)] tiny:grid-rows-[12rem_16rem]"
              : "grid-rows-[minmax(0,1fr)_auto] tiny:grid-rows-[12rem_auto]"
          }`}
        >
          <VideoStage meeting={meeting} session={session} role={role} />
          {!shown && <StatusDetail status={status} />}
          {shown && (
            <TranscriptPanel
              session={session}
              role={role}
              transcripts={transcripts}
              status={status}
              size={prefs.captionSize}
              onSize={(captionSize) => savePrefs({ ...prefs, captionSize })}
              handlers={handlers}
            />
          )}
        </main>
        {insights && wide && (
          <aside
            aria-label="Private insights"
            className="min-h-0 overflow-y-auto overscroll-contain border-l border-line bg-panel-2 pb-5"
          >
            <p className="px-5 pt-4 text-sm text-mist">Private to you. {personOf(session, "client")} doesn&apos;t see this.</p>
            {insights}
          </aside>
        )}
      </div>
      <Controls
        mic={{
          on: local.mic.track !== null,
          starting: local.mic.starting,
          toggle: () => (local.mic.track ? media.turnOff("mic") : void media.turnOn("mic", prefs.micId)),
        }}
        camera={{
          on: local.camera.track !== null,
          starting: local.camera.starting,
          toggle: () => (local.camera.track ? media.turnOff("camera") : void media.turnOn("camera", prefs.cameraId)),
        }}
        captions={{ shown, toggle: () => setShown(!shown) }}
        processing={{
          canStart: !ownBusy && !heldByOther,
          canStop: isProcessing(session) || ownBusy,
          blockedBy: heldByOther ? personOf(session, hold.role) : null,
          stopping,
          justStarted,
          start,
          stop,
        }}
        quiet={therapist && wide ? { on: quiet, toggle: () => setQuiet(!quiet) } : null}
        onInsights={insights && !wide ? () => setPanel("insights") : null}
        onLeave={() => (therapist ? setPanel("leave") : onLeave())}
      />

      <ConsentSheet
        session={session}
        role={role}
        open={panel === "consent"}
        onOpenChange={(open) => setPanel(open ? "consent" : null)}
        onProcessingRevoked={() => recognition.stop()}
      />
      {therapist && (
        <>
          <Sheet
            open={panel === "insights" && !wide}
            onOpenChange={(open) => setPanel(open ? "insights" : null)}
            flush
            title="Private insights"
            description={`Private to you. ${personOf(session, "client")} doesn't see this.`}
          >
            {insights}
          </Sheet>
          <Sheet
            place="center"
            open={panel === "leave"}
            onOpenChange={(open) => setPanel(open ? "leave" : null)}
            title="Leave the session?"
          >
            <p className="text-mist">
              Ending it closes the call and captions for both of you and opens the review. If you leave for now, you can
              come back.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Button variant="stop" onClick={end}>
                End session
              </Button>
              <Button onClick={onLeave}>Leave for now</Button>
            </div>
          </Sheet>
          <Source
            id={source}
            session={session}
            view={socket.view}
            onClose={() => setSource(null)}
          />
        </>
      )}
    </div>
  );
}

/** A line from this session opens from memory; anything else comes from the graph's evidence. */
function Source({
  id,
  session,
  view,
  onClose,
}: {
  id: string | null;
  session: SessionState;
  view: SessionView;
  onClose: () => void;
}) {
  const line = view.transcripts.find((item) => item.utterance_id === id && item.state !== "retracted");
  const graph = useApi<Graph>(id && !line ? `/sessions/${session.id}/graph` : null, view.graphVersion);
  const evidence = line
    ? transcriptToEvidence(line, session, view.contexts[line.utterance_id]?.context)
    : ((id && graph.data?.evidence[id]) ?? null);
  return <SourceDrawer open={id !== null} onOpenChange={(open) => !open && onClose()} evidence={evidence || null} />;
}
