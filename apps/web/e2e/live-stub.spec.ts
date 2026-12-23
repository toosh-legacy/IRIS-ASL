import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { API, join, launch, meeting, person, type Person } from "./helpers";

/**
 * The browser half of live captions against a stand-in for the provider. No request reaches
 * Sign-Speak: this checks our own signalling, relay and hang-up, not recognition.
 *
 * A local HTTP server takes the calls, because Playwright's routing drops requests sent while a
 * page unloads. A second page answers the offers and then plays the provider.
 */
async function provider(who: Person, status = 201) {
  const page = await who.context.newPage();
  await page.goto("about:blank");
  const calls: string[] = [];
  const offers: string[] = [];
  /** Offers are answered once this settles, so a test can hold a call in setup. */
  const gate = { open: Promise.resolve() };
  const server = createServer(async (request, response) => {
    response.setHeader("access-control-allow-origin", "*");
    response.setHeader("access-control-allow-headers", "authorization, content-type");
    response.setHeader("access-control-allow-methods", "POST, PATCH, DELETE");
    response.setHeader("access-control-expose-headers", "Location");
    if (request.method === "OPTIONS") return response.writeHead(204).end();
    calls.push(`${request.method} ${request.url}`);
    let body = "";
    for await (const chunk of request) body += chunk;
    if (request.method !== "POST") return response.writeHead(200).end();
    if (status !== 201)
      return response.writeHead(status, { "content-type": "application/json" }).end(REFUSED);
    offers.push(body);
    await gate.open;
    const sdp = await answer(page, body);
    response.writeHead(201, { "content-type": "application/sdp", location: "/calls/call_1" }).end(sdp);
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  who.context.on("close", () => server.close());
  // Our API runs in fixture mode, so its two live answers are given here.
  const credentials = {
    client_secret: "s8k_cs_stub",
    expires_at: 4102444800,
    ice_servers: [],
    calls_url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/calls`,
    modality: "slr",
  };
  await who.page.evaluate((live) => {
    const real = window.fetch;
    window.fetch = async (input, init) => {
      if (String(input).endsWith("/recognition/start")) {
        return Response.json({ mode: "live", stream_id: "str_stub", credentials: live });
      }
      if (String(input).endsWith("/recognition/call")) return new Response(null, { status: 204 });
      if (String(input).endsWith("/memory/query-captures"))
        return Response.json({ capture_id: "cap_stub", mode: "live", credentials: live });
      if (String(input).endsWith("/query-captures/cap_stub")) return new Response(null, { status: 204 });
      return real(input, init);
    };
  }, credentials);
  const emit = (event: object) =>
    page.evaluate(async (text) => {
      const w = window as unknown as { channel?: RTCDataChannel };
      while (w.channel?.readyState !== "open") await new Promise((done) => setTimeout(done, 50));
      w.channel.send(text);
    }, JSON.stringify(event));
  return { page, calls, offers, gate, emit };
}

const REFUSED = JSON.stringify({ error: { code: "insufficient_credits" } });

const answer = (page: Page, offer: string) =>
  page.evaluate(async (sdp) => {
    const pc = new RTCPeerConnection();
    Object.assign(window, { pc });
    pc.ondatachannel = ({ channel }) => Object.assign(window, { channel });
    await pc.setRemoteDescription({ type: "offer", sdp });
    await pc.setLocalDescription(await pc.createAnswer());
    if (pc.iceGatheringState !== "complete")
      await new Promise((done) => {
        pc.onicegatheringstatechange = () => pc.iceGatheringState === "complete" && done(null);
      });
    return pc.localDescription!.sdp;
  }, offer);

const sent = (page: Page) => {
  const frames: { type: string; code?: string; event?: { type?: string } }[] = [];
  page.on("websocket", (socket) =>
    socket.on("framesent", ({ payload }) => frames.push(JSON.parse(String(payload)))),
  );
  return frames;
};

test("live captions send video only, relay events, and hang up on stop", async ({ browser, request }) => {
  const demo = await launch(request);
  const client = await person(browser, demo, "client");
  const frames = sent(client.page);
  await join(client, demo);
  const stub = await provider(client);
  await meeting.start(client.page).click();
  await stub.emit({ type: "session.admitted" });
  await stub.emit({ type: "slr.transcript.delta", item_id: "i1", segments: [] });
  await expect.poll(() => frames.filter((f) => f.type === "provider.event").map((f) => f.event?.type)).toEqual([
    "session.admitted",
    "slr.transcript.delta",
  ]);
  // Audio section first and empty, then the signer's video.
  const sections = stub.offers[0].split(/(?=^m=)/m).slice(1);
  expect(sections[0]).toMatch(/^m=audio[^]*a=inactive/);
  expect(sections[1]).toMatch(/^m=video[^]*a=sendonly/);
  await expect.poll(() =>
    stub.page.evaluate(async () => {
      const { pc } = window as unknown as { pc: RTCPeerConnection };
      const reports = [...(await pc.getStats()).values()] as { type: string; kind?: string; packetsReceived?: number }[];
      return reports.some((r) => r.type === "inbound-rtp" && r.kind === "video" && (r.packetsReceived ?? 0) > 0);
    }),
  ).toBe(true);
  await meeting.stop(client.page).click();
  await expect.poll(() => stub.calls).toContain("DELETE /calls/call_1");
});

test("reloading during live captions ends the call and leaves them startable", async ({ browser, request }) => {
  const demo = await launch(request);
  const client = await person(browser, demo, "client");
  const frames = sent(client.page);
  await join(client, demo);
  const stub = await provider(client);
  await meeting.start(client.page).click();
  await stub.emit({ type: "session.admitted" });
  await expect.poll(() => frames.some((f) => f.type === "provider.event")).toBe(true);
  // Told to the server in the page's last moments. Playwright misses frames sent that late.
  await client.page.evaluate(() => {
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      localStorage.setItem("sent", `${localStorage.getItem("sent") ?? ""}${this.readyState}${String(data)}`);
      send.call(this, data);
    };
  });
  await client.page.reload();
  expect(await client.page.evaluate(() => localStorage.getItem("sent"))).toContain(
    '1{"type":"provider.failed","stream_id":"str_stub","code":"disconnected"}',
  );
  await expect(meeting.start(client.page)).toBeEnabled();
  await expect.poll(() => stub.calls).toContain("DELETE /calls/call_1");
});

test("a live failure is shown and never replaced by simulated lines", async ({ browser, request }) => {
  const demo = await launch(request);
  const client = await person(browser, demo, "client");
  await join(client, demo);
  await provider(client, 402);
  await meeting.start(client.page).click();
  await expect(client.page.getByRole("alert").filter({ hasText: "out of credits" })).toBeVisible();
  await expect(client.page.locator("[data-utterance-id]")).toHaveCount(0);
});

/** Video bytes the provider has received so far. */
const received = (page: Page) =>
  page.evaluate(async () => {
    const { pc } = window as unknown as { pc: RTCPeerConnection };
    const reports = [...(await pc.getStats()).values()] as { type: string; kind?: string; bytesReceived?: number }[];
    return reports.find((r) => r.type === "inbound-rtp" && r.kind === "video")?.bytesReceived ?? 0;
  });

/** Lets packets already on their way land, then expects nothing more. The provider never hangs up here. */
async function expectNoMoreVideo(page: Page) {
  await page.waitForTimeout(500);
  const before = await received(page);
  await page.waitForTimeout(1_500);
  expect(await received(page)).toBe(before);
}

test("the therapist's stop cuts the signer's video even in the provider's waiting room", async ({ browser, request }) => {
  const demo = await launch(request);
  const client = await person(browser, demo, "client");
  await join(client, demo);
  const stub = await provider(client);
  await meeting.start(client.page).click();
  await stub.emit({ type: "session.waiting", queue_position: 1 });
  await expect(client.page.getByText("You're number 1 in line.").first()).toBeVisible();
  await expect.poll(() => received(stub.page)).toBeGreaterThan(0);
  const stopped = await request.post(`${API}/api/sessions/${demo.session_id}/recognition/stop`, {
    headers: { Authorization: `Bearer ${demo.therapist.token}` },
    data: {},
  });
  expect(stopped.ok()).toBe(true);
  await expect.poll(() => stub.calls).toContain("DELETE /calls/call_1");
  await expectNoMoreVideo(stub.page);
});

test("the signer's video stops by itself after 20 s without our server", async ({ browser, request }) => {
  const demo = await launch(request);
  const client = await person(browser, demo, "client");
  await client.page.clock.install();
  let down = false;
  const cut: (() => Promise<void>)[] = [];
  await client.page.routeWebSocket(/\/events$/, (socket) => {
    if (down) return void socket.close({ code: 1011 });
    socket.connectToServer();
    cut.push(() => socket.close({ code: 1011 }));
  });
  await join(client, demo);
  const stub = await provider(client);
  await meeting.start(client.page).click();
  await stub.emit({ type: "session.admitted" });
  await expect.poll(() => received(stub.page)).toBeGreaterThan(0);
  down = true;
  await Promise.all(cut.map((close) => close()));
  await client.page.clock.runFor(10_000);
  expect(stub.calls).not.toContain("DELETE /calls/call_1");
  await client.page.clock.runFor(11_000);
  await expect.poll(() => stub.calls).toContain("DELETE /calls/call_1");
  await expectNoMoreVideo(stub.page);
});

/** A signer on their own page, ready to sign a search. `cameras` counts camera tracks still running. */
async function searcher(browser: Browser, request: APIRequestContext) {
  const demo = await launch(request);
  const client = await person(browser, demo, "client");
  const { page } = client;
  await page.clock.install();
  await page.goto("/history");
  await expect(page.getByRole("button", { name: "Sign a search" })).toBeVisible();
  const stub = await provider(client);
  await page.evaluate(() => {
    const devices = navigator.mediaDevices;
    const open = devices.getUserMedia.bind(devices);
    const tracks: MediaStreamTrack[] = [];
    Object.assign(window, { tracks });
    devices.getUserMedia = async (wanted) => {
      const stream = await open(wanted);
      tracks.push(...stream.getTracks());
      return stream;
    };
  });
  const cameras = () =>
    page.evaluate(() => {
      const { tracks } = window as unknown as { tracks: MediaStreamTrack[] };
      return tracks.filter((track) => track.readyState === "live").length;
    });
  const searches: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/memory/search")) searches.push(r.postData() ?? "");
  });
  const begin = async () => {
    await page.getByRole("button", { name: "Sign a search" }).click();
    expect(await cameras()).toBe(0);
    await page.getByRole("button", { name: "Agree and start" }).click();
    await expect(page.getByText("Waiting for signing")).toBeVisible();
    expect(await cameras()).toBe(1);
  };
  return { page, stub, cameras, searches, begin };
}
const opened = (calls: string[]) => calls.filter((c) => c.startsWith("POST"));

test("a signed search shows the words, searches only when told to, and hangs up", async ({ browser, request }) => {
  const { page, stub, cameras, searches, begin } = await searcher(browser, request);
  await begin();
  await stub.emit({ type: "session.admitted" });
  await stub.emit({ type: "slr.transcript.delta", item_id: "i1", text: "team", segments: [] });
  await stub.emit({ type: "slr.transcript.done", item_id: "i1", text: "team meeting", segments: [] });
  await expect(page.getByRole("status").getByText("team meeting")).toBeVisible();
  await page.getByRole("button", { name: "Finish signing" }).click();
  await expect(page.getByLabel("Your question")).toHaveValue("team meeting");
  expect(await cameras()).toBe(0);
  await expect.poll(() => stub.calls).toContain("DELETE /calls/call_1");
  await expectNoMoreVideo(stub.page);
  expect(opened(stub.calls)).toHaveLength(1);
  expect(searches).toEqual([]);
  await page.getByRole("button", { name: "Use this question" }).click();
  await expect.poll(() => searches.length).toBe(1);
  expect(searches[0]).toContain("team meeting");
});

test("cancelling a signed search releases the camera, hangs up and searches nothing", async ({ browser, request }) => {
  const { page, stub, cameras, searches, begin } = await searcher(browser, request);
  await begin();
  await stub.emit({ type: "session.admitted" });
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect.poll(cameras).toBe(0);
  await expect.poll(() => stub.calls).toContain("DELETE /calls/call_1");
  await expectNoMoreVideo(stub.page);
  expect(opened(stub.calls)).toHaveLength(1);
  expect(searches).toEqual([]);
});

test("a signed search the provider never admits gives up with an error", async ({ browser, request }) => {
  const { page, stub, cameras, begin } = await searcher(browser, request);
  await begin();
  await expect.poll(() => received(stub.page)).toBeGreaterThan(0);
  await page.clock.runFor(31_000);
  await expect(page.getByRole("alert").filter({ hasText: "didn't answer" })).toBeVisible();
  expect(await cameras()).toBe(0);
  await expect.poll(() => stub.calls).toContain("DELETE /calls/call_1");
});

test("cancelling a signed search during call setup turns the camera off at once", async ({ browser, request }) => {
  const { page, stub, cameras } = await searcher(browser, request);
  let answerNow = () => {};
  stub.gate.open = new Promise<void>((done) => (answerNow = done));
  const toggle = page.getByRole("button", { name: "Sign a search" });
  await toggle.click();
  await page.getByRole("button", { name: "Agree and start" }).click();
  await expect.poll(() => stub.offers.length).toBe(1);
  expect(await cameras()).toBe(1);
  await toggle.click(); // closes the panel
  await expect.poll(cameras, { timeout: 1_000 }).toBe(0);
  await expect(page.getByRole("alert").filter({ hasText: /search|service/ })).toHaveCount(0);
  expect(stub.calls).not.toContain("DELETE /calls/call_1");
  answerNow();
  await expect.poll(() => stub.calls).toContain("DELETE /calls/call_1");
  await expect(page.getByText("Waiting for signing")).toHaveCount(0);
});

test("a camera granted after a signed search was cancelled is released and never used", async ({ browser, request }) => {
  const { page, stub, cameras } = await searcher(browser, request);
  await page.evaluate(() => {
    const devices = navigator.mediaDevices;
    const open = devices.getUserMedia;
    devices.getUserMedia = async (wanted) => {
      await new Promise((grant) => Object.assign(window, { grant }));
      const stream = await open(wanted);
      Object.assign(window, { granted: true });
      return stream;
    };
  });
  await page.getByRole("button", { name: "Sign a search" }).click();
  await page.getByRole("button", { name: "Agree and start" }).click();
  await page.waitForFunction(() => "grant" in window);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.evaluate(() => (window as unknown as { grant: (go: boolean) => void }).grant(true));
  await page.waitForFunction(() => "granted" in window);
  await expect.poll(cameras, { timeout: 1_000 }).toBe(0);
  await page.waitForTimeout(500);
  expect(stub.calls).toEqual([]);
});
