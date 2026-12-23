import { Store } from "./session-store";
import type { Role, SignalPayload } from "./types";

export type CallStatus = "waiting" | "connecting" | "connected" | "reconnecting" | "failed" | "closed";
export interface CallState {
  status: CallStatus;
  remote: MediaStream | null;
  /** What the other person says they are sending. Null until they say. */
  remoteMedia: { mic: boolean; camera: boolean } | null;
}
export interface LocalTracks {
  audio: MediaStreamTrack | null;
  video: MediaStreamTrack | null;
}
const CONNECT_TIMEOUT = 20_000;
const MAX_RESTARTS = 3;

/** A new RTCPeerConnection gets a new SDP origin id, which is how we notice the peer reloaded. */
export const originId = (sdp: string | undefined) => /^o=\S+ (\d+)/m.exec(sdp ?? "")?.[1] ?? null;

/**
 * One peer-to-peer call. The client makes the first offer once it hears `ready`; a therapist
 * answers every `ready` with their own, so the order people arrive in does not matter.
 * After that it is ordinary perfect negotiation with the therapist polite.
 */
export class PeerCall extends Store<CallState> {
  private pc: RTCPeerConnection | null = null;
  private iceServers: RTCIceServer[] = [];
  private tracks: LocalTracks = { audio: null, video: null };
  private polite: boolean;
  private active = false;
  private makingOffer = false;
  private ignoringOffer = false;
  private remoteOrigin: string | null = null;
  private restarts = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    role: Role,
    private send: (payload: SignalPayload) => boolean,
    private createPeer = (config: RTCConfiguration) => new RTCPeerConnection(config),
  ) {
    super({ status: "waiting", remote: null, remoteMedia: null });
    this.polite = role === "therapist";
  }

  /** Call on every socket snapshot. A healthy call survives a signalling drop. */
  open(iceServers: RTCIceServer[]) {
    this.iceServers = iceServers;
    this.active = true;
    if (this.pc?.connectionState === "connected") return;
    if (this.state.status === "closed") this.set({ status: "waiting" });
    this.send({ kind: "ready" });
  }

  /** Manual recovery after `failed`. */
  retry() {
    this.drop("connecting");
    this.restarts = 0;
    this.watch();
    this.send({ kind: "ready" });
    if (!this.polite) this.connect();
  }

  close() {
    if (!this.active) return;
    this.active = false;
    this.send({ kind: "bye" });
    this.drop("closed");
  }

  setTracks(tracks: LocalTracks) {
    if (tracks.audio === this.tracks.audio && tracks.video === this.tracks.video) return;
    this.tracks = tracks;
    if (!this.active) return;
    this.attach().catch(() => {});
    this.sendMedia();
  }

  /** Signals are handled strictly in order, or a candidate could overtake its description. */
  handle(payload: SignalPayload): Promise<void> {
    this.queue = this.queue
      .then(() => this.receive(payload))
      .catch(() => {
        if (this.pc) this.recover(this.pc);
        // No connection could even be made, for example with WebRTC switched off in the browser.
        else if (this.active) this.drop("failed");
      });
    return this.queue;
  }

  private async receive(payload: SignalPayload) {
    if (!this.active) return;
    switch (payload.kind) {
      case "ready":
        this.restarts = 0;
        // Before the offer, so the therapist knows someone is here even if no offer can be made.
        this.sendMedia();
        if (this.polite) {
          this.send({ kind: "ready" });
          this.expectOffer();
        } else this.answerReady();
        return;
      case "media":
        this.set({ remoteMedia: { mic: payload.mic, camera: payload.camera } });
        return this.expectOffer();
      case "bye":
        this.drop("waiting");
        // They may only have closed one of two tabs. If another is still here, it answers.
        this.send({ kind: "ready" });
        return;
      case "candidate":
        if (!this.pc?.remoteDescription) return;
        try {
          await this.pc.addIceCandidate(payload.candidate ?? undefined);
        } catch (error) {
          if (!this.ignoringOffer) throw error;
        }
        return;
      case "description":
        return this.describe(payload.description);
    }
  }

  private async describe(description: RTCSessionDescriptionInit) {
    const origin = originId(description.sdp);
    const isOffer = description.type === "offer";
    if (isOffer && (!this.pc || (this.remoteOrigin && origin !== this.remoteOrigin))) this.create();
    const pc = this.pc;
    if (!pc) return;
    const collision = isOffer && (this.makingOffer || pc.signalingState !== "stable");
    this.ignoringOffer = !this.polite && collision;
    if (this.ignoringOffer) return;
    if (!isOffer && pc.signalingState !== "have-local-offer") return;

    await pc.setRemoteDescription(description);
    if (this.pc !== pc) return;
    this.remoteOrigin = origin;
    if (!isOffer) return;
    for (const transceiver of pc.getTransceivers()) transceiver.direction = "sendrecv";
    await this.attach();
    await pc.setLocalDescription();
    if (this.pc === pc && pc.localDescription)
      this.send({ kind: "description", description: pc.localDescription });
    this.sendMedia();
  }

  /**
   * When both people arrive at once the client hears `ready` twice. A second offer would race the
   * answer to the first, so while one is unanswered the same offer is repeated instead.
   */
  private answerReady() {
    if (!this.pc || this.pc.remoteDescription) return this.connect();
    if (this.pc.localDescription)
      this.send({ kind: "description", description: this.pc.localDescription });
  }

  /** Client side: both sections are always offered, so toggling a track never renegotiates. */
  private connect() {
    const pc = this.create();
    pc.addTransceiver("audio", { direction: "sendrecv" });
    pc.addTransceiver("video", { direction: "sendrecv" });
    this.attach().catch(() => {});
  }

  private create() {
    this.drop("connecting", this.state.remoteMedia);
    const pc = this.createPeer({ iceServers: this.iceServers });
    this.pc = pc;
    this.watch();
    pc.onicecandidate = ({ candidate }) => {
      if (this.pc === pc) this.send({ kind: "candidate", candidate: candidate?.toJSON() ?? null });
    };
    pc.ontrack = ({ track }) => {
      if (this.pc !== pc) return;
      this.set({ remote: new MediaStream([...(this.state.remote?.getTracks() ?? []), track]) });
    };
    pc.onnegotiationneeded = async () => {
      try {
        this.makingOffer = true;
        await pc.setLocalDescription();
        if (this.pc === pc && pc.localDescription)
          this.send({ kind: "description", description: pc.localDescription });
      } catch {
        this.recover(pc);
      } finally {
        this.makingOffer = false;
      }
    };
    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return;
      if (pc.connectionState === "connected") {
        clearTimeout(this.timer);
        this.restarts = 0;
        this.set({ status: "connected" });
        this.sendMedia();
      } else if (pc.connectionState === "disconnected") {
        this.set({ status: "reconnecting" });
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.recover(pc), 4_000);
      } else if (pc.connectionState === "failed") this.recover(pc);
    };
    return pc;
  }

  private recover(pc: RTCPeerConnection) {
    if (this.pc !== pc || pc.connectionState === "connected") return;
    if (this.restarts++ >= MAX_RESTARTS) return this.drop("failed");
    this.set({ status: "reconnecting" });
    this.watch();
    pc.restartIce();
  }

  /** Therapist side: the client is here, so an offer should follow. If their browser can't make one, say so. */
  private expectOffer() {
    if (!this.polite || this.pc || this.state.status !== "waiting") return;
    this.set({ status: "connecting" });
    this.watch();
  }

  private watch() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.state.status !== "connected") this.drop("failed");
    }, CONNECT_TIMEOUT);
  }

  private drop(status: CallStatus, remoteMedia: CallState["remoteMedia"] = null) {
    clearTimeout(this.timer);
    const pc = this.pc;
    this.pc = null;
    this.remoteOrigin = null;
    this.makingOffer = false;
    if (pc) {
      pc.onicecandidate = pc.ontrack = pc.onnegotiationneeded = pc.onconnectionstatechange = null;
      pc.close();
    }
    this.set({ status, remote: null, remoteMedia });
  }

  private async attach() {
    await Promise.all(
      (this.pc?.getTransceivers() ?? []).map((transceiver) =>
        transceiver.sender.replaceTrack(this.tracks[transceiver.receiver.track.kind as "audio" | "video"]),
      ),
    );
  }

  private sendMedia() {
    this.send({ kind: "media", mic: this.tracks.audio !== null, camera: this.tracks.video !== null });
  }
}
