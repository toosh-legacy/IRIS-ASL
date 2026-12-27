import { type Page } from "@playwright/test";
import { call, expect, heard, join, launch, meeting, person, test, transcripts } from "./helpers";

const frames = (page: Page) =>
  meeting.remoteVideo(page).evaluate((v: HTMLVideoElement) => v.getVideoPlaybackQuality().totalVideoFrames);

async function expectFlowing(page: Page) {
  await expect(meeting.remoteVideo(page)).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => frames(page), { timeout: 20_000 }).toBeGreaterThan(0);
  const before = await frames(page);
  await expect.poll(() => frames(page)).toBeGreaterThan(before + 5);
}

test("video really flows both ways, survives a reload, and is released on leaving", async ({ browser, request }) => {
  const { therapist, client } = await call(browser, request);
  await Promise.all([expectFlowing(therapist.page), expectFlowing(client.page)]);

  await client.page.reload();
  await Promise.all([expectFlowing(therapist.page), expectFlowing(client.page)]);

  const local = await client.page.evaluateHandle(() =>
    [...document.querySelectorAll("video")].flatMap((v) => (v.srcObject as MediaStream | null)?.getTracks() ?? []),
  );
  await meeting.leave(client.page).click();
  await expect.poll(() => local.evaluate((tracks) => tracks.every((t) => t.readyState === "ended"))).toBe(true);
  await expect(meeting.remoteVideo(therapist.page)).toHaveCount(0);
});

test("a dropped connection comes back with the same captions, once each", async ({ browser, request }) => {
  const demo = await launch(request);
  const client = await person(browser, demo, "client");
  // Lets the test cut the socket from outside, as a network drop would.
  await client.context.addInitScript(() => {
    const Native = window.WebSocket;
    const all: WebSocket[] = [];
    Object.assign(window, { cutSockets: () => all.splice(0).forEach((s) => s.close()) });
    window.WebSocket = class extends Native {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        all.push(this);
      }
    };
  });
  await join(client, demo);
  await heard(client, "relieved because");
  const snapshots = () => client.frames.filter((f) => f.type === "snapshot").length;
  const before = snapshots();
  await client.page.evaluate(() => (window as unknown as { cutSockets: () => void }).cutSockets());
  await expect.poll(snapshots).toBeGreaterThan(before);
  // The conversation goes on after the drop, and no line is on the screen twice.
  const count = transcripts(client).length;
  await expect.poll(() => transcripts(client).length).toBeGreaterThan(count);
  const ids = await client.page.locator("[data-utterance-id]").evaluateAll((all) => all.map((one) => one.getAttribute("data-utterance-id")));
  expect(new Set(ids).size).toBe(ids.length);
});

test("the meeting works without a camera and says why", async ({ browser, request }) => {
  const demo = await launch(request);
  const client = await person(browser, demo, "client", { denyMedia: true });
  await client.page.goto(`/setup?session=${demo.session_id}`);
  await expect(client.page.getByRole("main")).toContainText(/blocked the camera/i);
  await join(client, demo);
  await heard(client, "relieved because");
});
