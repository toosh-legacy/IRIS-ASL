import type { Page } from "@playwright/test";
import { axe, call, expect, meeting, noOverflow, test } from "./helpers";

const video = async (page: Page) => (await page.getByRole("region", { name: "Video", exact: true }).boundingBox())!;

test("the picture fills the window, and insights open beside it, never over it", async ({ browser, request }) => {
  const { therapist, client } = await call(browser, request);
  const full = await video(client.page);
  expect([full.x, full.y, full.width]).toEqual([0, 0, 1360]);
  expect(full.height).toBeGreaterThan(850 * 0.7);

  const { page } = therapist;
  const side = meeting.insights(page);
  await expect(side).toBeVisible();
  const beside = await video(page);
  expect(beside.x + beside.width).toBeLessThanOrEqual((await side.boundingBox())!.x);
  await page.getByRole("button", { name: "Insights", exact: true }).click();
  await expect.poll(async () => (await video(page)).width).toBe(1360);

  // A wide window has room for the second bar as well.
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.getByRole("button", { name: "Insights", exact: true }).click();
  await side.getByRole("button", { name: /^Feeling now/ }).click();
  await expect(meeting.history(page)).toBeVisible();
  await expect(side).toBeVisible();
  await axe(page);
});

test("the bar holds each control once, by name, and settings are a small menu", async ({ browser, request }) => {
  const { therapist, client } = await call(browser, request);
  for (const [who, names] of [
    [therapist, ["Mute", "Stop video", "CC", "Insights", "Settings", "End"]],
    [client, ["Unmute", "Stop video", "CC", "Settings", "Leave"]],
  ] as const) {
    const bar = who.page.getByRole("group", { name: "Call controls" });
    await expect(bar.locator("button:visible")).toHaveText([...names]);
  }
  const { page } = client;
  const settings = page.getByRole("button", { name: "Settings" });
  await settings.click();
  const menu = page.getByRole("group", { name: "Settings" });
  await expect(menu).toBeVisible();
  await expect(page.getByRole("switch")).toHaveCount(0);
  await axe(page);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(settings).toBeFocused();
});

test("a phone shows the person first, and insights fit under them", async ({ browser, request }) => {
  const { therapist } = await call(browser, request);
  const { page } = therapist;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(meeting.captions(page)).toBeVisible();
  await expect(meeting.insights(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Insights", exact: true }).click();
  await expect(meeting.insights(page)).toBeVisible();
  await noOverflow(page);
  expect((await video(page)).height).toBeGreaterThan(200);
});
