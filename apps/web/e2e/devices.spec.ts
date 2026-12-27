import type { Page } from "@playwright/test";
import { call, expect, launch, meeting, noOverflow, person, setup, setupPath, test } from "./helpers";

const SMALLEST = { width: 320, height: 568 };
const region = (page: Page) => page.getByRole("region", { name: "Story graph" });

test("the signer stays large with captions beside them when a phone is turned sideways", async ({ browser, request }) => {
  const { therapist, client } = await call(browser, request);
  const { page } = therapist;
  await meeting.start(client.page).click();
  await meeting.settled(page, "relieved because").waitFor();
  for (const size of [{ width: 390, height: 664 }, { width: 844, height: 390 }, { width: 667, height: 375 }, SMALLEST]) {
    await page.setViewportSize(size);
    // The picture was 0px high and the captions one line at these sizes once.
    await expect.poll(async () => (await meeting.remoteVideo(page).boundingBox())?.height ?? 0).toBeGreaterThan(140);
    await noOverflow(page);
    await expect(meeting.stop(page)).toBeInViewport({ ratio: 1 });
  }
  // Turning the phone is not scrolling: the newest line must still be on screen.
  await page.setViewportSize({ width: 390, height: 664 });
  await expect(page.getByRole("button", { name: /Jump to latest/ })).toHaveCount(0);
  await expect(page.locator("[data-utterance-id]").last()).toBeInViewport();
});

test("the patient page fits the smallest phone and opens patterns on the newest meeting", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page, problems } = await person(browser, demo, "therapist", { viewport: SMALLEST });
  const home = `/portal/patients/${demo.client_id}`;
  for (const path of ["/portal", "/portal/patients", home, `${home}?tab=calendar`, `${home}?tab=connections`, `${home}?tab=personal`, `${home}?tab=transcripts`, `/graph/${demo.client_id}`]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await noOverflow(page);
  }
  await page.goto(home);
  // A short history needs no scrolling at all; when it does need some, it opens at the newest visit.
  const left = await region(page).evaluate((e) => ({ now: e.scrollLeft, most: e.scrollWidth - e.clientWidth }));
  expect(left.now).toBeGreaterThanOrEqual(left.most - 1);
  expect(problems).toEqual([]);
});

test("keyboard focus stays close when the pressed button goes away", async ({ browser, request }) => {
  const { demo, therapist, client } = await call(browser, request);
  await meeting.start(client.page).press("Enter");
  await expect(meeting.stop(client.page)).toBeFocused();
  const line = meeting.settled(client.page, "relieved because");
  await line.getByRole("button", { name: "Confirm" }).press("Enter");
  await expect(line).toContainText("Confirmed by signer");
  await expect(line.locator(":focus")).toHaveCount(1);

  await client.page.goto("/history");
  const look = client.page.getByRole("switch", { name: "My therapist can look back at Session 2" });
  await expect(look).toBeChecked();
  const saved = client.page.waitForResponse((r) => r.url().includes("/sessions?") && r.request().method() === "GET");
  await look.press("Space");
  await saved;
  await expect(look).not.toBeChecked();
  await expect(look).toBeFocused();

  const { page } = therapist;
  await page.goto(`/portal/patients/${demo.client_id}?tab=calendar`);
  await page.getByRole("button", { name: "Plan a meeting" }).press("Enter");
  await page.getByRole("button", { name: "Add to calendar" }).press("Enter");
  await expect(page.getByRole("button", { name: "Plan a meeting" })).toBeFocused();
});

test("a lost network shows at once, and leaving survives a refresh", async ({ browser, request }) => {
  const { client } = await call(browser, request);
  const { page, context } = client;
  await expect(page.locator("header").getByText("Connected")).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText("Connection to SignMind lost")).toBeVisible({ timeout: 2000 });
  await context.setOffline(false);
  await expect(page.getByText("Connection to SignMind lost")).toHaveCount(0);

  await meeting.leave(page).click();
  await expect(page.getByRole("heading", { name: "You left the session" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "You left the session" })).toBeVisible();
  await expect(page.locator("video")).toHaveCount(0);
  await page.getByRole("button", { name: "Join again" }).click();
  await expect(meeting.leave(page)).toBeVisible();
});

test("the newest tab holds the call, and the older one can take it back", async ({ browser, request }) => {
  const { demo, therapist, client } = await call(browser, request);
  const playing = (page: Page) =>
    expect
      .poll(
        () =>
          meeting.remoteVideo(page).evaluate(async (node) => {
            const video = node as HTMLVideoElement;
            const before = video.currentTime;
            await new Promise((done) => setTimeout(done, 300));
            return video.currentTime > before;
          }).catch(() => false),
        { timeout: 20_000 },
      )
      .toBe(true);
  await playing(therapist.page);

  const second = await client.context.newPage();
  // The choices made in the first tab are kept, so there is only Join left to press.
  await second.goto(setupPath(demo));
  await setup.join(second).click();
  const older = client.page.getByRole("heading", { name: "This call is open in another tab" });
  await expect(older).toBeVisible();
  await playing(second);
  await playing(therapist.page);

  await client.page.getByRole("button", { name: "Use it here" }).click();
  await expect(second.getByRole("heading", { name: "This call is open in another tab" })).toBeVisible();
  await expect(older).toBeHidden();
  await playing(client.page);
  await playing(therapist.page);
});
