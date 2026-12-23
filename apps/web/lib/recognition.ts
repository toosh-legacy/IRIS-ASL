import { api, RequestError } from "./api";
import { Store } from "./session-store";
import type { ClientEvent, LiveCredentials, ProcessingState, RecognitionStart, SessionState } from "./types";

export type RecognitionPhase = "idle" | "starting" | "waiting" | "running" | "retrying" | "failed";
export interface RecognitionState {
  phase: RecognitionPhase;
  /** Place in the provider's waiting room, when it tells us. */
  queue: number | null;
  error: { code: string; message: string } | null;
}

const MESSAGES: Record<string, string> = {
  insufficient_credits: "The caption service account is out of credits.",
  account_suspended: "The caption service account is suspended.",
  quota_exceeded: "The caption service quota is used up.",
  waiting_timeout: "The caption service had no free slot. Try again in a few minutes.",
  too_many_waiting: "Too many sessions are waiting for the caption service. Try again in a few minutes.",
  session_expired: "The caption session reached its time limit. Start captions again.",
  overloaded: "The caption service is busy. Try again shortly.",
  invalid_api_key: "The caption service rejected this session's key. Start captions again.",
  no_camera: "Turn on your camera first. Captions are made from your signing.",
  no_microphone: "Turn on your microphone first. Captions are made from your speech.",
  connection_lost: "The connection to the caption service dropped.",
  no_answer: "The caption service didn't answer. Try again, or type your search.",
};
/** Trying again soon will not change these. */
const PERMANENT = new Set([
  "insufficient_credits",
  "account_suspended",
  "quota_exceeded",
  "realtime_disabled",
  "beta_required",
  "model_not_available",
  "not_available",
  "invalid_model",
  "unsupported_language",
  "invalid_sdp",
  "wrong_key_type",
  "waiting_timeout",
  "too_many_waiting",
  "no_camera",
  "no_microphone",
]);
const MAX_RETRIES = 2;
/** A signed search gives up if the provider has not let it in by then. */
const ADMIT_LIMIT_MS = 30_000;
const retryDelay = (attempt: number) => 1_000 * 3 ** attempt;

export class RecognitionError extends Error {
  constructor(readonly code: string) {
    super(MESSAGES[code] ?? "The caption service stopped working. The call is still on.");
  }
}

export function canRetry(error: unknown) {
  if (error instanceof RequestError) return error.code === "network";
  return error instanceof RecognitionError && !PERMANENT.has(error.code);
}
const isKnown = (error: unknown): error is RecognitionError | RequestError =>
  error instanceof RecognitionError || error instanceof RequestError;

/** RFC 8840 fragment for the candidates found since the offer was posted. */
export function sdpFragment(candidates: (RTCIceCandidateInit | null)[], kindOf: (mid: string) => string) {
  const sections = new Map<string, string[]>();
  let done = false;
  for (const item of candidates) {
    if (!item?.candidate) {
      done = true;
      continue;
    }
    const mid = item.sdpMid ?? "0";
    sections.set(mid, [...(sections.get(mid) ?? []), `a=${item.candidate}`]);
  }
  const lines = [...sections].flatMap(([mid, found]) => [
    `m=${kindOf(mid)} 9 UDP/TLS/RTP/SAVPF 0`,
    `a=mid:${mid}`,
    ...found,
  ]);
  if (done) lines.push("a=end-of-candidates");
  return lines.join("\r\n") + "\r\n";
}

export interface ProviderEvent {
  type?: string;
  fatal?: boolean;
  reason?: string;
  item_id?: string;
  text?: string;
  queue_position?: number | null;
  error?: { code?: string };
  session?: { config?: { slr?: { sign_activity_detection?: { autotrigger?: boolean } } } };
}

/** Each transcript event carries its utterance's full text so far, so later ones replace earlier ones. */
export class QueryText {
  private items = new Map<string, { text: string; done: boolean }>();
  apply(event: ProviderEvent): { text: string; settled: boolean } | null {
    const match = /^(?:slr|asr)\.transcript\.(delta|done)$/.exec(event.type ?? "");
    if (!match || typeof event.text !== "string") return null;
    this.items.set(event.item_id ?? "", { text: event.text.trim(), done: match[1] === "done" });
    return this.current;
  }
  get current() {
    const items = [...this.items.values()];
    return {
      text: items.map((item) => item.text).filter(Boolean).join(" "),
      settled: items.every((item) => item.done),
    };
  }
}

/** Browser side of one provider call. */
class ProviderCall {
  private pc: RTCPeerConnection;
  private channel: RTCDataChannel | null = null;
  private callUrl: string | null = null;
  private pending: (RTCIceCandidateInit | null)[] = [];
  private closed = false;

  constructor(
    private credentials: LiveCredentials,
    private track: MediaStreamTrack,
    private hooks: {
      event: (event: ProviderEvent) => void;
      failed: (error: RecognitionError) => void;
    },
  ) {
    this.pc = new RTCPeerConnection({ iceServers: credentials.ice_servers });
  }

  async open(): Promise<string> {
    const { pc, credentials } = this;
    const channel = pc.createDataChannel("sign-speak-events");
    this.channel = channel;
    channel.onmessage = ({ data }) => {
      if (this.closed) return;
      let event: ProviderEvent;
      try {
        event = JSON.parse(String(data)) as ProviderEvent;
      } catch {
        return;
      }
      if (!event || typeof event !== "object") return;
      this.hooks.event(event);
      // With autotrigger on, the provider starts and stops by itself.
      if (
        event.type === "session.admitted" &&
        credentials.modality === "slr" &&
        !event.session?.config?.slr?.sign_activity_detection?.autotrigger
      )
        this.send("slr.start");
      if (event.type === "error" && event.fatal) this.fail(event.error?.code ?? "internal_error");
      if (event.type === "session.ended") this.fail(event.reason ?? "connection_lost");
    };
    channel.onclose = () => this.fail("connection_lost");
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") this.fail("connection_lost");
    };
    pc.onicecandidate = ({ candidate }) => {
      this.pending.push(candidate?.toJSON() ?? null);
      this.trickle();
    };
    // The provider reads the first section as audio and the second as video. A signer's
    // microphone is never sent: that audio section stays empty.
    if (credentials.modality === "slr") pc.addTransceiver("audio", { direction: "inactive" });
    pc.addTransceiver(this.track, { direction: "sendonly" });

    await pc.setLocalDescription(await pc.createOffer());
    const response = await fetch(credentials.calls_url, {
      method: "POST",
      headers: { Authorization: `Bearer ${credentials.client_secret}`, "Content-Type": "application/sdp" },
      body: pc.localDescription?.sdp,
    }).catch(() => {
      throw new RecognitionError("connection_lost");
    });
    if (response.status !== 201) {
      const body = (await response.json().catch(() => null)) as { error?: { code?: string } } | null;
      throw new RecognitionError(body?.error?.code ?? "internal_error");
    }
    const location = response.headers.get("Location");
    if (!location) throw new RecognitionError("internal_error");
    this.callUrl = new URL(location, credentials.calls_url).href;
    // Closed while the request was in flight: the provider side still has to be hung up.
    if (this.closed) {
      this.hangUp();
      throw new RecognitionError("hung_up");
    }
    await pc.setRemoteDescription({ type: "answer", sdp: await response.text() });
    this.trickle();
    return this.callUrl;
  }

  send(type: "slr.start" | "slr.stop") {
    if (this.channel?.readyState === "open")
      this.channel.send(JSON.stringify({ type, event_id: crypto.randomUUID() }));
  }

  replaceTrack(track: MediaStreamTrack | null) {
    const kind = this.credentials.modality === "slr" ? "video" : "audio";
    const sender = this.pc.getTransceivers().find((item) => item.receiver.track.kind === kind)?.sender;
    void sender?.replaceTrack(track).catch(() => this.fail("connection_lost"));
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.hangUp();
    this.pc.close();
  }

  private fail(code: string) {
    if (this.closed) return;
    this.close();
    this.hooks.failed(new RecognitionError(code));
  }

  private hangUp() {
    if (!this.callUrl) return;
    void fetch(this.callUrl, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${this.credentials.client_secret}` },
      keepalive: true,
    }).catch(() => {});
  }

  private trickle() {
    if (!this.callUrl || !this.pending.length || this.closed) return;
    const body = sdpFragment(
      this.pending.splice(0),
      (mid) => this.pc.getTransceivers().find((item) => item.mid === mid)?.receiver.track.kind ?? "audio",
    );
    void fetch(this.callUrl, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${this.credentials.client_secret}`,
        "Content-Type": "application/trickle-ice-sdpfrag",
      },
      body,
    }).catch(() => {});
  }
}

/**
 * Starts and stops captions for this person's own stream. In fixture mode the server produces the
 * simulated lines and this opens no connection at all. A live failure is reported, never papered over.
 */
export class Recognition extends Store<RecognitionState> {
  /** Bumped by every start and stop, so work left over from an older run knows to give up. */
  private run = 0;
  private failures = 0;
  private starting: Promise<RecognitionStart> | null = null;
  private call: ProviderCall | null = null;
  /** The server has reported this run as under way, so a later "not running" is about this run. */
  private seenLive = false;
  /** The live stream the server believes this browser is feeding. */
  private streamId: string | null = null;
  private track: MediaStreamTrack | null = null;

  constructor(
    private sessionId: string,
    private send: (event: ClientEvent) => boolean,
  ) {
    super({ phase: "idle", queue: null, error: null });
  }

  start() {
    const run = ++this.run;
    this.failures = 0;
    this.hangUp();
    this.set({ phase: "starting", queue: null, error: null });
    return this.connect(run);
  }

  /**
   * Stops processing for everyone and keeps it stopped. A start still in flight could reach the
   * server after this stop and lift the hold, so once it has settled the stop is sent again.
   */
  async halt(): Promise<SessionState> {
    const starting = this.starting;
    this.stop();
    const run = this.run;
    const post = () => api<SessionState>(`/sessions/${this.sessionId}/recognition/stop`, { body: {} });
    const first = post();
    if (!starting) return first;
    await Promise.allSettled([starting, first]);
    return run === this.run ? post() : first;
  }

  /**
   * For leaving or closing the page. The server ends the stream at once instead of waiting out its
   * reconnect grace, and nobody is held.
   */
  leave() {
    if (this.streamId) this.send({ type: "provider.failed", stream_id: this.streamId, code: "disconnected" });
    this.stop();
  }

  /** Local only: closes this browser's capture. */
  stop() {
    this.run++;
    this.hangUp();
    this.set({ phase: "idle", queue: null, error: null });
  }

  setTrack(track: MediaStreamTrack | null) {
    if (this.track === track) return;
    this.track = track;
    this.call?.replaceTrack(track);
  }

  /**
   * The other person, a consent change or the server can end the stream; follow it at once, even
   * before the provider admits us. The server's own hang-up can fail, so closing here is what
   * guarantees that no more video leaves this browser.
   */
  follow(state: ProcessingState, heldByOther = false) {
    if (heldByOther && this.call) return this.stop();
    if (state === "active" || state === "starting") this.seenLive = true;
    else if (this.seenLive) {
      this.seenLive = false;
      // While retrying nothing is being sent, and the pause is our own failure report coming back.
      if (this.state.phase !== "idle" && this.state.phase !== "failed" && this.state.phase !== "retrying")
        this.stop();
    }
  }

  private async connect(run: number): Promise<void> {
    let streamId: string | null = null;
    try {
      const request = api<RecognitionStart>(`/sessions/${this.sessionId}/recognition/start`, { body: {} });
      this.starting = request;
      const { stream_id, credentials } = await request.finally(() => {
        if (this.starting === request) this.starting = null;
      });
      if (run !== this.run) return;
      // Kept in demo mode too, so that leaving can end the stream at once.
      streamId = this.streamId = stream_id;
      if (!credentials) return this.set({ phase: "running" });
      if (!this.track) throw new RecognitionError(credentials.modality === "slr" ? "no_camera" : "no_microphone");
      const call = new ProviderCall(credentials, this.track, {
        event: (event) => {
          this.send({ type: "provider.event", stream_id, event });
          if (event.type === "session.waiting") this.set({ phase: "waiting", queue: event.queue_position ?? null });
          if (event.type === "session.admitted") this.set({ phase: "running", queue: null });
        },
        failed: (error) => {
          if (run === this.run && this.call === call) void this.retry(run, stream_id, error);
        },
      });
      this.call = call;
      const call_url = await call.open();
      if (run !== this.run) return;
      if (this.state.phase !== "running") this.set({ phase: "waiting" });
      await api(`/sessions/${this.sessionId}/recognition/call`, { body: { stream_id, call_url } });
    } catch (error) {
      if (run === this.run) await this.retry(run, streamId, error);
    }
  }

  private async retry(run: number, streamId: string | null, error: unknown) {
    this.hangUp();
    if (streamId)
      this.send({ type: "provider.failed", stream_id: streamId, code: isKnown(error) ? error.code : "internal_error" });
    if (this.failures >= MAX_RETRIES || !canRetry(error))
      return this.set({
        phase: "failed",
        queue: null,
        error: isKnown(error)
          ? { code: error.code, message: error.message }
          : { code: "internal_error", message: "Captions couldn't start. The call is still on." },
      });
    this.set({ phase: "retrying", queue: null });
    await new Promise((resolve) => setTimeout(resolve, retryDelay(this.failures++)));
    if (run === this.run) await this.connect(run);
  }

  private hangUp() {
    this.call?.close();
    this.call = null;
    this.streamId = null;
    this.seenLive = false;
  }
}

/**
 * One signed search, on its own provider call. The words go only to `onText`: they stay in this
 * browser until the person has read them and submitted the search.
 */
export async function startQueryCapture(
  credentials: LiveCredentials,
  handlers: {
    onState?: (state: ProcessingState) => void;
    onText: (text: string, settled: boolean) => void;
    onError: (message: string) => void;
    /** The provider's address for this call, so the server can hang up if this page can't. */
    onCall?: (callUrl: string) => void;
    /** Cancel: camera off and call closed at once, however far setup had got. */
    signal?: AbortSignal;
  },
): Promise<{ stop: () => Promise<void>; stream: MediaStream | null }> {
  const inert = { stop: async () => {}, stream: null };
  const slr = credentials.modality === "slr";
  let stream: MediaStream;
  handlers.onState?.("starting");
  try {
    stream = await navigator.mediaDevices.getUserMedia(
      slr ? { video: { width: { ideal: 1280 }, height: { ideal: 720 } } } : { audio: true },
    );
  } catch {
    handlers.onState?.("error");
    handlers.onError(
      `SignMind couldn't use your ${slr ? "camera" : "microphone"}. Allow it in the browser's site settings, or type your search.`,
    );
    return inert;
  }
  if (handlers.signal?.aborted) {
    stream.getTracks().forEach((track) => track.stop());
    return inert;
  }

  const query = new QueryText();
  let settled: (() => void) | null = null;
  let over = false;
  const closing = () => call.close();
  const release = () => {
    clearTimeout(limit);
    handlers.signal?.removeEventListener("abort", abandon);
    window.removeEventListener("pagehide", closing);
    stream.getTracks().forEach((track) => track.stop());
  };
  const abandon = () => {
    over = true;
    call.close();
    release();
    settled?.();
  };
  const failed = (error: unknown) => {
    if (over) return;
    abandon();
    handlers.onState?.("error");
    handlers.onError(isKnown(error) ? error.message : "The signed search couldn't start. Type your search instead.");
  };
  let refusal = "no_answer";
  const limit = setTimeout(() => failed(new RecognitionError(refusal)), ADMIT_LIMIT_MS);
  const call = new ProviderCall(credentials, stream.getTracks()[0], {
    event: (event) => {
      if (event.type === "session.waiting") refusal = "waiting_timeout";
      if (event.type === "session.admitted") {
        clearTimeout(limit);
        handlers.onState?.("active");
      }
      const update = query.apply(event);
      if (!update) return;
      handlers.onText(update.text, update.settled);
      if (update.settled) settled?.();
    },
    failed,
  });
  window.addEventListener("pagehide", closing);
  handlers.signal?.addEventListener("abort", abandon);
  try {
    // On its own line: `onCall?.(await ...)` skips the call itself when nobody passed onCall.
    const callUrl = await call.open();
    handlers.onCall?.(callUrl);
  } catch (error) {
    failed(error);
    return inert;
  }

  return {
    stream,
    async stop() {
      if (over) return;
      over = true;
      call.send("slr.stop");
      release();
      // The final text follows slr.stop. Wait briefly for it, but only if a phrase is unfinished.
      if (!query.current.settled)
        await Promise.race([
          new Promise<void>((resolve) => (settled = resolve)),
          new Promise((resolve) => setTimeout(resolve, 5_000)),
        ]);
      call.close();
      handlers.onState?.("idle");
    },
  };
}
