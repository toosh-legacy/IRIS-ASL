import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RequestError } from "./api";
import { canRetry, QueryText, Recognition, RecognitionError, sdpFragment } from "./recognition";

type Reply = { status: number; body?: unknown };
/** Requests in order, each answered when the test says so. */
let requests: { path: string; reply: (reply: Reply) => void }[] = [];
const paths = () => requests.map((request) => request.path);
const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  requests = [];
  vi.stubGlobal("fetch", (url: string) =>
    new Promise<Response>((resolve) =>
      requests.push({
        path: url.replace(/^.*\/recognition\//, ""),
        reply: ({ status, body = {} }) => resolve(new Response(JSON.stringify(body), { status })),
      }),
    ),
  );
  vi.stubGlobal("RTCPeerConnection", class {
    constructor() {
      throw new Error("no provider connection may be opened here");
    }
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const fixture: Reply = { status: 200, body: { mode: "fixture", stream_id: "st", credentials: null } };
const refusal = (status: number, code: string): Reply => ({ status, body: { error: { code, message: code } } });

describe("Recognition", () => {
  it("opens no provider connection in fixture mode", async () => {
    const recognition = new Recognition("s", () => true);
    const started = recognition.start();
    requests[0].reply(fixture);
    await started;
    expect(recognition.get()).toEqual({ phase: "running", queue: null, error: null });
  });

  it("sends stop again after a start that was still in flight, so stop wins", async () => {
    const recognition = new Recognition("s", () => true);
    void recognition.start();
    void recognition.halt();
    expect(paths()).toEqual(["start", "stop"]);
    expect(recognition.get().phase).toBe("idle");
    requests[1].reply({ status: 200 });
    await flush();
    expect(paths()).toHaveLength(2);
    requests[0].reply(fixture);
    await flush();
    expect(paths()).toEqual(["start", "stop", "stop"]);
    expect(recognition.get().phase).toBe("idle");
  });

  it("surfaces a refusal at once and does not retry it", async () => {
    const recognition = new Recognition("s", () => true);
    const started = recognition.start();
    requests[0].reply(refusal(403, "consent_required"));
    await started;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(paths()).toEqual(["start"]);
    expect(recognition.get()).toMatchObject({ phase: "failed", error: { code: "consent_required" } });
  });

  it("asks for the camera before opening a live call, and tells the server", async () => {
    const send = vi.fn(() => true);
    const recognition = new Recognition("s", send);
    const started = recognition.start();
    requests[0].reply({ status: 200, body: { mode: "live", stream_id: "st", credentials: { modality: "slr" } } });
    await started;
    expect(recognition.get().error?.code).toBe("no_camera");
    expect(send).toHaveBeenCalledWith({ type: "provider.failed", stream_id: "st", code: "no_camera" });
  });

  it("follows a stop made by someone else, but not the idle state before it began", async () => {
    const recognition = new Recognition("s", () => true);
    const started = recognition.start();
    requests[0].reply(fixture);
    await started;
    recognition.follow("idle");
    expect(recognition.get().phase).toBe("running");
    recognition.follow("active");
    recognition.follow("paused");
    expect(recognition.get().phase).toBe("idle");
  });
});

it("retries only what trying again can fix", () => {
  expect(canRetry(new RecognitionError("overloaded"))).toBe(true);
  expect(canRetry(new RecognitionError("insufficient_credits"))).toBe(false);
  expect(canRetry(new RequestError("network", "", 0))).toBe(true);
  expect(canRetry(new RequestError("held_by_other", "", 409))).toBe(false);
});

it("groups trickled candidates by media section", () => {
  const body = sdpFragment(
    [{ candidate: "candidate:1", sdpMid: "0" }, { candidate: "candidate:2", sdpMid: "1" }, null],
    (mid) => (mid === "0" ? "audio" : "video"),
  );
  expect(body).toBe(
    "m=audio 9 UDP/TLS/RTP/SAVPF 0\r\na=mid:0\r\na=candidate:1\r\nm=video 9 UDP/TLS/RTP/SAVPF 0\r\na=mid:1\r\na=candidate:2\r\na=end-of-candidates\r\n",
  );
});

it("replaces an utterance's text with each update and joins separate utterances", () => {
  const query = new QueryText();
  query.apply({ type: "slr.transcript.delta", item_id: "1", text: "When did" });
  expect(query.apply({ type: "slr.transcript.done", item_id: "1", text: "When did I" })?.settled).toBe(true);
  expect(query.apply({ type: "slr.transcript.delta", item_id: "2", text: "feel left out" })).toEqual({
    text: "When did I feel left out",
    settled: false,
  });
  expect(query.apply({ type: "usage.update" })).toBeNull();
});
