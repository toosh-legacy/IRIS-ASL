import { useMemo, useSyncExternalStore } from "react";
import { API_BASE, getIdentity, type Identity } from "./api";
import type {
  ClientEvent,
  Retrieval,
  ServerEvent,
  SessionState,
  SignalPayload,
  Transcript,
  UtteranceContext,
} from "./types";

/** Smallest thing useSyncExternalStore needs. The meeting's long-lived objects all extend it. */
export class Store<T extends object> {
  private listeners = new Set<() => void>();
  constructor(protected state: T) {}
  get = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  protected set(patch: Partial<T>) {
    this.state = { ...this.state, ...patch };
    for (const listener of [...this.listeners]) listener();
  }
}
export function useStore<T extends object>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

const noSubscription = () => () => {};
/** `undefined` while the server render is being replaced, then the tab's identity or null. */
export function useIdentity(): Identity | null | undefined {
  const raw = useSyncExternalStore(
    noSubscription,
    () => JSON.stringify(getIdentity()),
    () => undefined,
  );
  return useMemo(() => (raw === undefined ? undefined : (JSON.parse(raw) as Identity | null)), [raw]);
}

export type ContextStatus = "loading" | "ready" | "error" | "removed";
export interface SessionView {
  session: SessionState | null;
  /** Ordered by start time. A line keeps its place while its text changes. */
  transcripts: Transcript[];
  /** Therapist only. Always empty for a client, because the server never sends it. */
  contexts: Record<string, { status: ContextStatus; context: UtteranceContext | null }>;
  retrieval: Retrieval | null;
  graphVersion: number;
  lastSequence: number;
  /** Lines removed since the last snapshot, so a late update cannot bring one back. */
  removed: ReadonlySet<string>;
}
export const emptyView: SessionView = {
  session: null,
  transcripts: [],
  contexts: {},
  retrieval: null,
  graphVersion: 0,
  lastSequence: -1,
  removed: new Set(),
};

export function upsertTranscript(view: SessionView, next: Transcript): SessionView {
  if (view.removed.has(next.utterance_id)) return view;
  const index = view.transcripts.findIndex((line) => line.utterance_id === next.utterance_id);
  if (index < 0) {
    const later = view.transcripts.findIndex((line) => line.t_start_ms > next.t_start_ms);
    const at = later < 0 ? view.transcripts.length : later;
    return {
      ...view,
      transcripts: [...view.transcripts.slice(0, at), next, ...view.transcripts.slice(at)],
    };
  }
  const previous = view.transcripts[index];
  // Confirming and flagging keep the revision, so an equal one still applies.
  if (next.revision < previous.revision) return view;
  const transcripts = view.transcripts.map((line, at) => (at === index ? next : line));
  if (next.state !== "retracted" && next.text === previous.text) return { ...view, transcripts };

  // The words changed, so anything derived from the old ones is out of date.
  const contexts = { ...view.contexts };
  if (next.state === "retracted") delete contexts[next.utterance_id];
  else if (contexts[next.utterance_id])
    contexts[next.utterance_id] = { status: "loading", context: null };
  return {
    ...view,
    transcripts,
    contexts,
    retrieval: view.retrieval?.for_utterance_id === next.utterance_id ? null : view.retrieval,
  };
}

export function removeTranscript(view: SessionView, id: string): SessionView {
  const contexts = { ...view.contexts };
  delete contexts[id];
  return {
    ...view,
    contexts,
    transcripts: view.transcripts.filter((line) => line.utterance_id !== id),
    retrieval: view.retrieval?.for_utterance_id === id ? null : view.retrieval,
    removed: new Set(view.removed).add(id),
  };
}

const isStale = (view: SessionView, id: string | null, revision: number | null) => {
  if (id === null) return false;
  if (view.removed.has(id)) return true;
  const line = view.transcripts.find((item) => item.utterance_id === id);
  if (!line) return false;
  return line.state === "retracted" || (revision !== null && revision < line.revision);
};

export function reduceEvent(view: SessionView, event: ServerEvent): SessionView {
  if (event.type === "snapshot") {
    const contexts: SessionView["contexts"] = {};
    for (const context of event.therapist?.contexts ?? [])
      contexts[context.utterance_id] = { status: "ready", context };
    return {
      session: event.session,
      transcripts: [...event.transcripts].sort((a, b) => a.t_start_ms - b.t_start_ms),
      contexts,
      retrieval: event.therapist?.retrieval ?? null,
      graphVersion: view.graphVersion + 1,
      lastSequence: event.sequence,
      removed: new Set(),
    };
  }
  // Signals, errors and pongs carry no session state, so they never move the cursor.
  if (event.type === "signal" || event.type === "error" || event.type === "pong") return view;
  if (event.sequence <= view.lastSequence) return view;
  const current = { ...view, lastSequence: event.sequence };

  switch (event.type) {
    case "session.state":
      return { ...current, session: event.session };
    case "consent.updated":
      return current.session
        ? { ...current, session: { ...current.session, consents: event.consents } }
        : current;
    case "provider.status":
      return current.session
        ? {
            ...current,
            session: {
              ...current.session,
              streams: { ...current.session.streams, [event.status.stream]: event.status },
            },
          }
        : current;
    case "transcript.updated":
      return upsertTranscript(current, event.transcript);
    case "transcript.removed":
      return removeTranscript(current, event.utterance_id);
    case "context.updated": {
      const contexts = { ...current.contexts };
      if (event.status === "removed") {
        delete contexts[event.utterance_id];
        return { ...current, contexts };
      }
      if (isStale(current, event.utterance_id, event.context?.source_revision ?? null)) return current;
      contexts[event.utterance_id] = { status: event.status, context: event.context };
      return { ...current, contexts };
    }
    case "retrieval.updated":
      return isStale(current, event.retrieval.for_utterance_id, event.retrieval.source_revision)
        ? current
        : { ...current, retrieval: event.retrieval };
    case "graph.updated":
      return { ...current, graphVersion: current.graphVersion + 1 };
    default:
      return current;
  }
}

export type Connection = "connecting" | "open" | "reconnecting" | "closed";
export type Refusal = "auth" | "not_found" | "origin" | "elsewhere";
const REFUSALS: Record<number, Refusal> = { 4401: "auth", 4403: "origin", 4404: "not_found", 4409: "elsewhere" };

export const reconnectDelay = (attempt: number, random = Math.random()) =>
  Math.min(10_000, 500 * 2 ** attempt) * (0.75 + random * 0.5);

interface SocketState {
  view: SessionView;
  connection: Connection;
  refusal: Refusal | null;
  /** Last non-fatal message from the server. */
  notice: { code: string; message: string } | null;
}

export class SessionStore extends Store<SocketState> {
  onSignal: ((payload: SignalPayload) => void) | null = null;
  private readyListeners = new Set<() => void>();
  private socket: WebSocket | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private attempt = 0;
  private running = false;

  constructor(private sessionId: string) {
    super({ view: emptyView, connection: "connecting", refusal: null, notice: null });
  }

  start(token: string) {
    this.running = true;
    this.attempt = 0;
    this.set({ connection: "connecting", refusal: null });
    const retryNow = () => {
      if (!this.running || this.socket) return;
      clearTimeout(this.timer);
      this.open(token);
    };
    // A socket can look open for most of a minute after the network has gone. Say so at once.
    const goneOffline = () => {
      const { socket } = this;
      if (!this.running || !socket) return;
      this.lost(token);
      socket.close();
    };
    window.addEventListener("online", retryNow);
    window.addEventListener("offline", goneOffline);
    this.open(token);
    return () => {
      window.removeEventListener("online", retryNow);
      window.removeEventListener("offline", goneOffline);
      this.stop();
    };
  }

  stop() {
    this.running = false;
    clearTimeout(this.timer);
    clearInterval(this.heartbeat);
    const socket = this.socket;
    this.socket = null;
    socket?.close(1000);
    this.set({ connection: "closed" });
  }

  send(event: ClientEvent): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN || this.state.connection !== "open") return false;
    this.socket.send(JSON.stringify(event));
    return true;
  }

  /** Runs after every snapshot, including the ones that follow a reconnect. */
  onReady(listener: () => void) {
    this.readyListeners.add(listener);
    return () => {
      this.readyListeners.delete(listener);
    };
  }

  /** Applies a REST reply. The revision check keeps it from undoing a newer socket event. */
  apply = (transcript: Transcript) => this.set({ view: upsertTranscript(this.state.view, transcript) });
  remove = (id: string) => this.set({ view: removeTranscript(this.state.view, id) });
  /** The socket is the authority on session state, so a REST reply only fills in while it is down. */
  applySession = (session: SessionState) => {
    if (this.state.connection !== "open") this.set({ view: { ...this.state.view, session } });
  };

  private open(token: string) {
    const socket = new WebSocket(`${API_BASE.replace(/^http/, "ws")}/api/sessions/${this.sessionId}/events`);
    this.socket = socket;
    let answered = true;
    socket.onopen = () => {
      if (this.socket !== socket) return socket.close();
      socket.send(JSON.stringify({ type: "auth", token } satisfies ClientEvent));
      clearInterval(this.heartbeat);
      // Counted in ticks, not elapsed time: background tabs run timers late.
      this.heartbeat = setInterval(() => {
        if (!answered) return socket.close();
        answered = false;
        socket.send(JSON.stringify({ type: "ping" } satisfies ClientEvent));
      }, 20_000);
    };
    socket.onmessage = ({ data }) => {
      if (this.socket !== socket) return;
      answered = true;
      let event: ServerEvent;
      try {
        event = JSON.parse(String(data)) as ServerEvent;
      } catch {
        return;
      }
      if (event.schema_version !== 1 || event.session_id !== this.sessionId) return;
      if (event.type === "signal") return this.onSignal?.(event.payload);
      if (event.type === "error") return this.set({ notice: { code: event.code, message: event.message } });
      if (event.type === "pong") return;
      const view = reduceEvent(this.state.view, event);
      if (event.type === "snapshot") {
        this.attempt = 0;
        this.set({ view, connection: "open", notice: null });
        for (const listener of [...this.readyListeners]) listener();
      } else if (view !== this.state.view) this.set({ view });
    };
    socket.onclose = ({ code }) => {
      if (this.socket !== socket) return;
      const refusal = REFUSALS[code] ?? null;
      if (this.running && (refusal || this.state.view.session?.state === "ended")) {
        this.running = false;
        this.socket = null;
        clearInterval(this.heartbeat);
        return this.set({ connection: "closed", refusal });
      }
      this.lost(token);
    };
  }

  private lost(token: string) {
    this.socket = null;
    clearInterval(this.heartbeat);
    if (!this.running) return;
    this.set({ connection: this.state.view.session ? "reconnecting" : "connecting" });
    this.timer = setTimeout(() => this.open(token), reconnectDelay(this.attempt++));
  }
}
