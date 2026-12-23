import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Page } from "@playwright/test";
import { join, launch, meeting, person, type Person } from "./helpers";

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
      return real(input, init);
    };
  }, credentials);
  const emit = (event: object) =>
    page.evaluate(async (text) => {
      const w = window as unknown as { channel?: RTCDataChannel };
      while (w.channel?.readyState !== "open") await new Promise((done) => setTimeout(done, 50));
      w.channel.send(text);
    }, JSON.stringify(event));
  return { page, calls, offers, emit };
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
