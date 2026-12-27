import type { Page } from "@playwright/test";
import { axe, call, expect, meeting, noOverflow, test } from "./helpers";

const RELIEF = "Today I felt relieved because a colleague shared the slides ahead of time.";
const box = async (page: Page) => (await page.getByRole("region", { name: "Video", exact: true }).boundingBox())!;
const close = (page: Page, name: string) => page.getByRole("button", { name: `Close ${name}` });

test("the call opens on the picture, and panels come and go beside it", async ({ browser, request }) => {
  const { therapist, client } = await call(browser, request);
  for (const { page, role } of [therapist, client]) {
    await close(page, "transcript").click();
    await expect(page.getByRole("complementary")).toHaveCount(0);
    // Closing hands the keyboard back to the button that opened it.
    await expect(page.getByRole("button", { name: "Transcript" })).toBeFocused();
    const full = await box(page);
    expect(full.x).toBe(0);
    expect(full.y).toBe(0);
    expect(full.width).toBe(1360);
    expect(full.height).toBeGreaterThan(850 * 0.7);

    // Each choice is one switch away, and what the other person allows is listed too.
    await meeting.open(page, "Settings");
    const settings = page.getByRole("complementary", { name: "Settings" });
    await expect(settings.getByRole("switch")).toHaveCount(role === "client" ? 3 : 2);
    await expect(settings.getByRole("heading", { name: /^What .+ shares$/ })).toBeVisible();
    // The picture gives way, so the panel never lies over the signer's hands.
    const beside = await box(page);
    expect(beside.x + beside.width).toBeLessThanOrEqual((await settings.boundingBox())!.x);
    await axe(page);
    await close(page, "settings").click();
    expect((await box(page)).width).toBe(1360);
  }
  await expect(client.page.getByRole("button", { name: "Insights" })).toHaveCount(0);
});

test("the therapist picks which analytics to watch, and a draft note survives closing", async ({ browser, request }) => {
  const { therapist } = await call(browser, request);
  const { page } = therapist;
  await meeting.open(page, "Insights");
  const side = meeting.insights(page);
  const context = side.getByRole("region", { name: "Current context" });
  await expect(context).toBeVisible();
  await side.getByRole("button", { name: "Context", exact: true }).click();
  await expect(context).toBeHidden();
  await side.getByRole("button", { name: "Note", exact: true }).click();
  await side.getByRole("textbox").fill("Half a thought");
  await axe(page);
  await meeting.open(page, "Transcript");
  await expect(side).toBeHidden();
  await meeting.open(page, "Insights");
  await expect(side.getByRole("textbox")).toHaveValue("Half a thought");
  await expect(context).toBeHidden();
});

test("the signer reads, confirms and corrects without opening the transcript first", async ({ browser, request }) => {
  const { therapist, client } = await call(browser, request);
  const { page } = client;
  await close(page, "transcript").click();
  await meeting.start(page).click();
  const captions = meeting.captions(page);
  await expect(captions).toContainText(RELIEF);
  await captions.getByRole("button", { name: "Confirm" }).first().click();
  await expect(meeting.line(therapist.page, /./).filter({ hasText: "Confirmed by signer" })).not.toHaveCount(0);

  // A request to check a line is shown even when every panel and the captions are off.
  await expect(captions).toContainText("I could watch the interpreter");
  await expect(captions.getByRole("button", { name: "Confirm" })).not.toHaveCount(0);
  await meeting.stop(page).click();
  await meeting.line(therapist.page, /./).getByRole("button", { name: "Ask to check" }).first().click();
  await page.getByRole("button", { name: "Hide captions" }).click();
  await expect(captions).toBeHidden();
  await page.getByRole("button", { name: "Check it" }).click();
  await expect(page.getByRole("textbox", { name: "Corrected text" })).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  for (const name of ["Transcript", "Settings"] as const) {
    await meeting.open(page, name);
    await noOverflow(page);
    // The signer keeps seeing the other person on a phone, too.
    expect((await box(page)).height).toBeGreaterThan(200);
  }
});
