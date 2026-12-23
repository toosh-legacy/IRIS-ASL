import { RequestError, api } from "@/lib/api";
import { startQueryCapture } from "@/lib/recognition";
import { Store } from "@/lib/session-store";
import type { LiveCredentials, Mode } from "@/lib/types";

export interface CaptureState {
  step: "idle" | "consent" | "starting" | "running" | "finishing" | "review" | "failed";
  mode: Mode | null;
  text: string;
  message: string;
  stream: MediaStream | null;
}
const IDLE: CaptureState = { step: "idle", mode: null, text: "", message: "", stream: null };
const POLL_MS = 500;

/** One signed search question. Nothing is searched here: it ends with text for the person to check. */
export class QueryCapture extends Store<CaptureState> {
  /** Bumped by every begin and cancel. Work that finds a newer number cleans up and says nothing. */
  private run = 0;
  private abort: AbortController | null = null;
  private active: { id: string; stop: () => Promise<void> } | null = null;

  constructor(private clientId: string) {
    super(IDLE);
  }

  ask = () => this.set({ ...IDLE, step: "consent" });
  edit = (text: string) => this.set({ text });

  cancel = () => {
    this.run++;
    this.abort?.abort();
    void this.release();
    this.set(IDLE);
  };

  begin = async () => {
    const run = ++this.run;
    this.abort?.abort();
    void this.release();
    this.set({ ...IDLE, step: "starting" });
    try {
      const { capture_id, mode, credentials } = await api<{
        capture_id: string;
        mode: Mode;
        credentials: LiveCredentials | null;
      }>(this.path, { body: { consent_live_processing: true } });
      // Cancelled while the server was answering: the camera must never open.
      if (run !== this.run) return void this.discard(capture_id);
      this.active = { id: capture_id, stop: async () => {} };
      this.set({ mode });
      if (credentials) await this.runLive(run, credentials);
      else await this.poll(run, capture_id);
    } catch (cause) {
      this.fail(
        run,
        cause instanceof RequestError ? cause.message : "The signed search could not start. Type your search instead.",
      );
    }
  };

  /** Live text can still settle while the call closes, so it is read only afterwards. */
  finish = async () => {
    if (this.state.step !== "running") return;
    const run = this.run;
    this.set({ step: "finishing" });
    await this.release();
    if (run === this.run) this.settle();
  };

  private get path() {
    return `/clients/${this.clientId}/memory/query-captures`;
  }

  private async runLive(run: number, credentials: LiveCredentials) {
    const { signal } = (this.abort = new AbortController());
    const live = await startQueryCapture(credentials, {
      signal,
      onText: (text) => {
        if (run === this.run) this.set({ text });
      },
      onError: (message) => this.fail(run, message),
    });
    // Cancelled or failed while the camera was opening.
    if (run !== this.run || this.state.step !== "starting" || !this.active) return void live.stop();
    this.active.stop = live.stop;
    this.set({ step: "running", stream: live.stream });
  }

  private async poll(run: number, id: string) {
    this.set({ step: "running" });
    while (run === this.run && this.state.step === "running") {
      const { state, text } = await api<{ state: "provisional" | "settled"; text: string }>(`${this.path}/${id}`);
      if (run !== this.run || this.state.step !== "running") return;
      this.set({ text });
      if (state === "settled") {
        void this.release();
        return this.settle();
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
  }

  private settle() {
    this.set(
      this.state.text.trim()
        ? { step: "review", stream: null }
        : { step: "failed", stream: null, message: "No signing was recognised. Try again, or type your search." },
    );
  }

  private fail(run: number, message: string) {
    // Finishing deletes the server's copy, so a poll still in flight can fail harmlessly.
    if (run !== this.run || !["starting", "running"].includes(this.state.step)) return;
    void this.release();
    this.set({ ...IDLE, step: "failed", message });
  }

  /** Releases the camera and the provider call, then the server's copy. */
  private async release() {
    const active = this.active;
    this.active = null;
    if (!active) return;
    await active.stop().catch(() => {});
    await this.discard(active.id);
  }
  private discard(id: string) {
    return api<void>(`${this.path}/${id}`, { method: "DELETE" }).catch(() => {});
  }
}
