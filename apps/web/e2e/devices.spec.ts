import type { Page } from "@playwright/test";
import { call, expect, launch, meeting, noOverflow, person, setupPath, test } from "./helpers";

const SMALLEST = { width: 320, height: 568 };
const region = (page: Page) => page.getByRole("region", { name: "Story graph" });

test("the picture stays large at every phone size, with insights open or closed", async ({ browser, request }) => {
  const { therapist } = await call(browser, request);
  const { page } = therapist;
  await expect(page.locator("[data-utterance-id]").first()).toBeVisible();
  for (const size of [{ width: 390, height: 664 }, { width: 844, height: 390 }, { width: 667, height: 375 }, SMALLEST]) {
    await page.setViewportSize(size);
    for (let turn = 0; turn < 2; turn++) {
      // The picture was 0px high and the captions one line at these sizes once.
      await expect.poll(async () => (await meeting.remoteVideo(page).boundingBox())?.height ?? 0, { message: JSON.stringify(size) }).toBeGreaterThan(140);
      await noOverflow(page);
      await expect(page.locator("[data-utterance-id]").last()).toBeInViewport();
      await page.getByRole("button", { name: "Insights", exact: true }).click();
    }
  }
});

test("the patient page fits the smallest phone and opens patterns on the newest meeting", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page, problems } = await person(browser, demo, "therapist", { viewport: SMALLEST });
  const home = `/portal/patients/${demo.client_id}`;
  for (const path of ["/portal", "/portal/patients", home, `${home}?tab=visits`, `${home}?tab=notes`]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await noOverflow(page);
  }
  await page.goto(home);
  await page.getByText("Read line by line").click();
  // A short history needs no scrolling at all; when it does need some, it opens at the newest visit.
  const left = await region(page).evaluate((e) => ({ now: e.scrollLeft, most: e.scrollWidth - e.clientWidth }));
  expect(left.now).toBeGreaterThanOrEqual(left.most - 1);
  expect(problems).toEqual([]);
});

test("keyboard focus stays close when the pressed button goes away", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page } = await person(browser, demo, "client");
  await page.goto("/portal");
  await page.getByRole("button", { name: "Add a reminder" }).press("Enter");
  await expect(page.getByLabel("Remind me to")).toBeFocused();
  await page.keyboard.type("Pack the tablet");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("checkbox", { name: /Pack the tablet/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add a reminder" })).toBeFocused();
});

test("a lost network shows at once, and leaving survives a refresh", async ({ browser, request }) => {
  const { client } = await call(browser, request);
  const { page, context } = client;
  await expect(page.locator("[data-utterance-id]").first()).toBeVisible();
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
  await second.getByRole("button", { name: "Join", exact: true }).click();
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
