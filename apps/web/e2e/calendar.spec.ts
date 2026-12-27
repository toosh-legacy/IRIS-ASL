import { axe, expect, launch, person, rest, test } from "./helpers";
import type { Reminder } from "../lib/types";

test("the calendar stays put while months turn, and the keyboard walks it", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page, problems } = await person(browser, demo, "therapist");
  await page.goto("/portal");
  const grid = page.getByRole("grid");
  await expect(grid.getByText("Sam Okoro").first()).toBeVisible();
  const before = await grid.boundingBox();
  for (let turn = 0; turn < 3; turn++) {
    await page.getByRole("button", { name: "Next month" }).click();
    expect(await grid.boundingBox()).toEqual(before);
  }
  await page.getByRole("button", { name: "Today" }).click();
  await grid.locator('button[tabindex="0"]').focus();
  const start = await page.evaluate(() => (document.activeElement as HTMLElement).dataset.day);
  await page.keyboard.press("ArrowDown");
  const week = await page.evaluate(() => (document.activeElement as HTMLElement).dataset.day);
  expect((Date.parse(week!) - Date.parse(start!)) / 86_400_000).toBe(7);
  expect(problems).toEqual([]);
});

test("a reminder lives on the calendar, and only its author ever has it", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page } = await person(browser, demo, "therapist");
  await page.goto("/portal");
  await page.getByRole("button", { name: "Add a reminder" }).click();
  await page.getByLabel("Remind me to").fill("Call the interpreter");
  await axe(page);
  await page.getByRole("button", { name: "Save reminder" }).click();
  const tick = page.getByRole("checkbox", { name: /Call the interpreter/ });
  await tick.click();
  await expect(tick).toBeChecked();
  const seen = await rest<{ reminders: Reminder[] }>(request, demo, "client", "/reminders");
  expect(seen.reminders.map((one) => one.title)).not.toContain("Call the interpreter");

  // A colour can be switched off beside the calendar.
  const chip = page.getByRole("grid").getByText("Call the interpreter");
  await expect(chip).toBeVisible();
  await page.getByRole("checkbox", { name: "Reminder", exact: true }).uncheck();
  await expect(chip).toHaveCount(0);
});

test("choosing a person opens what matters about them beside the calendar", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page } = await person(browser, demo, "therapist");
  await page.goto("/portal/patients");
  await page.getByRole("button", { name: /^Jordan Vale/ }).click();
  await expect(page.getByRole("heading", { name: "Coming up" })).toBeVisible();
  await axe(page);
  await page.getByRole("link", { name: "Open full history of Jordan Vale" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Jordan Vale" })).toBeVisible();
});
