import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Page } from "@playwright/test";
import { API, expect, join, launch, meeting, person, type Person, test } from "./helpers";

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
  // A live session with both people in it, as far as this browser can tell.
  await who.context.addInitScript((live) => {
    const parse = JSON.parse;
    JSON.parse = (text: string, reviver?: (key: string, value: unknown) => unknown) => {
      const value = parse(text, reviver);
      const session = value?.session;
      if (session?.participants) {
        session.mode = "live";
        for (const one of session.participants) one.online = !sessionStorage.getItem("alone");
      }
      return value;
    };
    // Patched here and not with routes, which drop requests sent while a page unloads.
    const real = window.fetch;
    window.fetch = async (input, init) => {
      if (String(input).endsWith("/recognition/start"))
        return Response.json({ mode: "live", stream_id: "str_stub", credentials: live });
      if (String(input).endsWith("/recognition/call")) return new Response(null, { status: 204 });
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

test("live captions send video only, relay events, and hang up on leaving", async ({ browser, request }) => {
  const demo = await launch(request);
  const client = await person(browser, demo, "client");
  const frames = sent(client.page);
  const stub = await provider(client);
  await join(client, demo);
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
  await meeting.leave(client.page).click();
  await expect.poll(() => stub.calls).toContain("DELETE /calls/call_1");
});

test("live captions end soon after the other person has gone", async ({ browser, request }) => {
  const demo = await launch(request);
  const client = await person(browser, demo, "client");
  const stub = await provider(client);
  await join(client, demo);
  await stub.emit({ type: "session.admitted" });
  await expect.poll(() => received(stub.page)).toBeGreaterThan(0);
  // From here on the stub says nobody else is there. Any news of the session delivers that.
  await client.page.evaluate(() => sessionStorage.setItem("alone", "yes"));
  await join(await person(browser, demo, "therapist"), demo);
  await expect.poll(() => stub.calls, { timeout: 15_000 }).toContain("DELETE /calls/call_1");
  await expectNoMoreVideo(stub.page);
});

test("reloading during live captions ends the call and starts a new one", async ({ browser, request }) => {
  const demo = await launch(request);
  const client = await person(browser, demo, "client");
  const frames = sent(client.page);
  const stub = await provider(client);
  await join(client, demo);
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
  await expect.poll(() => stub.calls).toContain("DELETE /calls/call_1");
  await expect.poll(() => stub.offers.length).toBe(2);
});

test("a live failure is shown and never replaced by simulated lines", async ({ browser, request }) => {
  const demo = await launch(request);
  const client = await person(browser, demo, "client");
  await provider(client, 402);
  await join(client, demo);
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
  const stub = await provider(client);
  await join(client, demo);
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
  const stub = await provider(client);
  await join(client, demo);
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
