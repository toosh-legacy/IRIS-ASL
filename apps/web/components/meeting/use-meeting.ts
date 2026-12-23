import { useEffect, useState } from "react";
import { api, type Identity } from "@/lib/api";
import { Recognition } from "@/lib/recognition";
import { PeerCall } from "@/lib/rtc";
import { SessionStore, useStore } from "@/lib/session-store";
import { LocalMedia } from "./local-media";
import type { Prefs } from "./prefs";

/** The server ends a stream after this long without its speaker, and a stop can't reach us meanwhile. */
const OFFLINE_LIMIT_MS = 20_000;

const loadIce = () =>
  api<{ ice_servers: RTCIceServer[] }>("/config").then(
    (config) => config.ice_servers,
    // Host candidates still connect two people on one network.
    () => [],
  );

function create(sessionId: string, identity: Identity) {
  const store = new SessionStore(sessionId);
  const media = new LocalMedia();
  const call = new PeerCall(identity.user.role, (payload) => store.send({ type: "signal", payload }));
  const recognition = new Recognition(sessionId, (event) => store.send(event));
  store.onSignal = (payload) => void call.handle(payload);
  return { store, media, call, recognition };
}

/** Owns everything with a lifetime: socket, camera, call and captions. Unmounting releases it all. */
export function useMeeting(sessionId: string, identity: Identity, prefs: Prefs) {
  const [parts] = useState(() => create(sessionId, identity));
  const { token } = identity;
  const { role } = identity.user;
  const [start] = useState(prefs);

  useEffect(() => {
    const { store, media, call, recognition } = parts;
    let mounted = true;
    let ice: Promise<RTCIceServer[]> | null = null;
    const release = () => {
      recognition.leave();
      call.close();
      media.dispose();
    };
    const pass = () => {
      const { camera, mic } = media.get();
      call.setTracks({ audio: mic.track, video: camera.track });
      recognition.setTrack(role === "client" ? camera.track : mic.track);
    };
    let offline: ReturnType<typeof setTimeout> | undefined;
    const follow = () => {
      const { connection, view, refusal } = store.get();
      const { session } = view;
      if (connection === "open") {
        clearTimeout(offline);
        offline = undefined;
      } else offline ??= setTimeout(() => recognition.stop(), OFFLINE_LIMIT_MS);
      // Another tab has the call now: let go of the camera and the connection here.
      if (refusal === "elsewhere" && call.get().status !== "closed") release();
      if (!session) return;
      const hold = session.processing_hold;
      recognition.follow(session.streams[role].state, hold !== null && hold.role !== role);
      if (session.state === "ended" && call.get().status !== "closed") release();
    };
    const ready = () => {
      if (store.get().view.session?.state === "ended") return;
      ice ??= loadIce();
      void ice.then((servers) => {
        if (mounted) call.open(servers);
      });
    };
    const unsubscribe = [media.subscribe(pass), store.subscribe(follow), store.onReady(ready)];
    const disconnect = store.start(token);
    if (start.camera) void media.turnOn("camera", start.cameraId);
    if (start.mic) void media.turnOn("mic", start.micId);
    // Leaving released the camera and the call, so a page the browser kept for Back has to start again.
    const restored = ({ persisted }: PageTransitionEvent) => {
      if (persisted) window.location.reload();
    };
    window.addEventListener("pagehide", release);
    window.addEventListener("pageshow", restored);
    navigator.mediaDevices?.addEventListener("devicechange", media.refreshDevices);

    return () => {
      mounted = false;
      clearTimeout(offline);
      window.removeEventListener("pagehide", release);
      window.removeEventListener("pageshow", restored);
      navigator.mediaDevices?.removeEventListener("devicechange", media.refreshDevices);
      for (const stop of unsubscribe) stop();
      release();
      disconnect();
    };
  }, [parts, token, role, start]);

  return {
    ...parts,
    socket: useStore(parts.store),
    local: useStore(parts.media),
    remote: useStore(parts.call),
    captions: useStore(parts.recognition),
  };
}
export type Meeting = ReturnType<typeof useMeeting>;
