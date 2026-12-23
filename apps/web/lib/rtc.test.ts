import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { originId, PeerCall } from "./rtc";
import type { SignalPayload } from "./types";

let made = 0;
/** Enough of RTCPeerConnection to run negotiation, including implicit rollback. */
class FakePeer {
  readonly origin = ++made;
  signalingState = "stable";
  connectionState = "new";
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  onnegotiationneeded: (() => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  restartIce = vi.fn(() => this.onnegotiationneeded?.());
  close = vi.fn();
  addIceCandidate = vi.fn(async () => {});
  private transceivers: { direction: string; receiver: { track: { kind: string } }; sender: { replaceTrack: (track: unknown) => Promise<void> } }[] = [];
  addTransceiver(kind: string) {
    this.add(kind);
    if (this.transceivers.length === 1) queueMicrotask(() => this.onnegotiationneeded?.());
  }
  private add(kind: string) {
    this.transceivers.push({
      direction: "sendrecv",
      receiver: { track: { kind } },
      sender: { replaceTrack: vi.fn(async () => {}) },
    });
  }
  getTransceivers = () => this.transceivers;
  async setLocalDescription() {
    const type = this.signalingState === "have-remote-offer" ? "answer" : "offer";
    this.localDescription = { type, sdp: `o=- ${this.origin} 2 IN IP4 127.0.0.1` };
    this.signalingState = type === "offer" ? "have-local-offer" : "stable";
  }
  async setRemoteDescription(description: RTCSessionDescriptionInit) {
    this.remoteDescription = description;
    this.signalingState = description.type === "offer" ? "have-remote-offer" : "stable";
    if (!this.transceivers.length) ["audio", "video"].forEach((kind) => this.add(kind));
  }
  become(state: string) {
    this.connectionState = state;
    this.onconnectionstatechange?.();
  }
}

function person(role: "client" | "therapist") {
  const sent: SignalPayload[] = [];
  const peers: FakePeer[] = [];
  const call = new PeerCall(
    role,
    (payload) => (sent.push(payload), true),
    () => {
      peers.push(new FakePeer());
      return peers[peers.length - 1] as unknown as RTCPeerConnection;
    },
  );
  return { call, sent, peers };
}
/** Carries queued signals both ways, in order, until neither side has anything to say. */
async function deliver(a: ReturnType<typeof person>, b: ReturnType<typeof person>) {
  for (let quiet = 0; quiet < 3; ) {
    const [fromA, fromB] = [a.sent.splice(0), b.sent.splice(0)];
    for (const payload of fromA) await b.call.handle(payload);
    for (const payload of fromB) await a.call.handle(payload);
    await vi.advanceTimersByTimeAsync(1);
    quiet = fromA.length || fromB.length ? 0 : quiet + 1;
  }
}
const kinds = (sent: SignalPayload[]) => sent.map((item) => (item.kind === "description" ? item.description.type : item.kind));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it("reads the SDP origin id", () => {
  expect(originId("v=0\r\no=- 4611 2 IN IP4 127.0.0.1\r\n")).toBe("4611");
  expect(originId(undefined)).toBeNull();
});

it.each([
  ["together", true, true],
  ["client first", true, false],
  ["therapist first", false, true],
])("connects one matching pair when people arrive %s", async (_, clientEarly, therapistEarly) => {
  const client = person("client");
  const therapist = person("therapist");
  if (clientEarly) client.call.open([]);
  if (therapistEarly) therapist.call.open([]);
  if (!(clientEarly && therapistEarly)) {
    // Whoever is alone talks to nobody.
    client.sent.length = therapist.sent.length = 0;
    client.call.open([]);
    therapist.call.open([]);
  }
  await deliver(client, therapist);
  const [mine, theirs] = [client.peers.at(-1)!, therapist.peers.at(-1)!];
  expect(mine.signalingState).toBe("stable");
  expect(originId(mine.remoteDescription?.sdp)).toBe(String(theirs.origin));
  expect(originId(theirs.remoteDescription?.sdp)).toBe(String(mine.origin));
});

it("repeats an unanswered offer instead of racing it with a second one", async () => {
  const client = person("client");
  client.call.open([]);
  await client.call.handle({ kind: "ready" });
  await vi.advanceTimersByTimeAsync(1);
  await client.call.handle({ kind: "ready" });
  expect(client.peers).toHaveLength(1);
  expect(kinds(client.sent).filter((kind) => kind === "offer")).toHaveLength(2);
});

it("starts over when the therapist reloads", async () => {
  const client = person("client");
  const before = person("therapist");
  client.call.open([]);
  before.call.open([]);
  await deliver(client, before);
  client.peers[0].become("connected");
  expect(client.call.get().status).toBe("connected");

  const after = person("therapist");
  after.call.open([]);
  await deliver(client, after);
  expect(client.peers[0].close).toHaveBeenCalled();
  expect(originId(client.peers.at(-1)!.remoteDescription?.sdp)).toBe(String(after.peers.at(-1)!.origin));
});

it("keeps a healthy call through a signalling reconnect", async () => {
  const client = person("client");
  const therapist = person("therapist");
  client.call.open([]);
  therapist.call.open([]);
  await deliver(client, therapist);
  client.peers[0].become("connected");
  client.sent.length = 0;
  client.call.open([]);
  expect(client.sent).toEqual([]);
});

it("lets the impolite client ignore an offer that collides with its own", async () => {
  const client = person("client");
  client.call.open([]);
  await client.call.handle({ kind: "ready" });
  await vi.advanceTimersByTimeAsync(1);
  await client.call.handle({ kind: "description", description: { type: "offer", sdp: "o=- 999 2" } });
  expect(client.peers[0].signalingState).toBe("have-local-offer");
  expect(kinds(client.sent)).not.toContain("answer");
});

it("gives up after bounded restarts and says so", async () => {
  const client = person("client");
  client.call.open([]);
  await client.call.handle({ kind: "ready" });
  for (let attempt = 0; attempt < 4; attempt++) client.peers[0].become("failed");
  expect(client.call.get().status).toBe("failed");
  expect(client.peers[0].restartIce).toHaveBeenCalledTimes(3);
  expect(client.peers[0].close).toHaveBeenCalled();
});

it("reports a browser that can't make a connection, on both sides", async () => {
  const sent: SignalPayload[] = [];
  const client = new PeerCall("client", (payload) => sent.push(payload) > 0, () => {
    throw new ReferenceError("RTCPeerConnection is not defined");
  });
  client.open([]);
  await client.handle({ kind: "ready" });
  expect(client.get().status).toBe("failed");
  expect(sent.at(-1)?.kind).toBe("media");

  // The client was here first, so their camera state is all the therapist ever hears.
  const therapist = person("therapist");
  therapist.call.open([]);
  await therapist.call.handle({ kind: "media", mic: false, camera: false });
  await vi.advanceTimersByTimeAsync(20_000);
  expect(therapist.call.get().status).toBe("failed");
  // It still answers if the other person turns up later in a browser that can.
  await therapist.call.handle({ kind: "description", description: { type: "offer", sdp: "o=- 999 2" } });
  expect(therapist.peers).toHaveLength(1);
});

it("says goodbye and closes on leave", async () => {
  const client = person("client");
  client.call.open([]);
  await client.call.handle({ kind: "ready" });
  client.call.close();
  expect(client.sent.at(-1)).toEqual({ kind: "bye" });
  expect(client.peers[0].close).toHaveBeenCalled();
  expect(client.call.get()).toMatchObject({ status: "closed", remote: null });
});

it("asks whether another tab is still here after a goodbye", async () => {
  const therapist = person("therapist");
  therapist.call.open([]);
  await therapist.call.handle({ kind: "bye" });
  expect(therapist.sent.at(-1)).toEqual({ kind: "ready" });
  expect(therapist.call.get().status).toBe("waiting");
});
