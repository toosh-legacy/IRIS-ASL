import { axe, expect, launch, person, rest, test } from "./helpers";
import type { Reminder } from "../lib/types";

test("the calendar stays put while months turn, and the keyboard walks it", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page, problems } = await person(browser, demo, "therapist");
  await page.goto("/portal");
  const grid = page.getByRole("grid");
  await expect(grid.getByText("Jordan").first()).toBeVisible();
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

test("a therapist sets a reminder for a patient, who ticks it off", async ({ browser, request }) => {
  const demo = await launch(request);
  const [therapist, client] = await Promise.all([person(browser, demo, "therapist"), person(browser, demo, "client")]);
  const { page } = therapist;
  await page.goto("/portal");
  await page.getByRole("button", { name: "Add to calendar" }).click();
  await page.getByRole("radio", { name: "Reminder" }).check();
  await page.getByLabel("What should they do?").fill("Ask for the slides");
  await page.getByRole("combobox", { name: "Patient" }).selectOption({ label: "Jordan Vale" });
  await page.getByLabel("Type").selectOption({ label: "Check-in" });
  await axe(page);
  await page.getByRole("button", { name: "Save reminder" }).click();
  await expect(page.getByText("Check-in: Ask for the slides")).toBeVisible();
  // Doing it is up to the patient.
  await expect(page.getByRole("checkbox")).toHaveCount(0);

  await client.page.goto("/portal");
  const tick = client.page.getByRole("checkbox", { name: /Ask for the slides/ });
  await tick.click();
  await expect(tick).toBeChecked();
  await expect(client.page.getByRole("button", { name: "Delete reminder Ask for the slides" })).toHaveCount(0);
  const { reminders } = await rest<{ reminders: Reminder[] }>(request, demo, "therapist", "/reminders");
  expect(reminders.find((one) => one.title === "Ask for the slides")?.done).toBe(true);
});

test("a patient's own reminder is theirs alone", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page } = await person(browser, demo, "client");
  await page.goto("/portal");
  await page.getByRole("button", { name: "Add a reminder" }).click();
  await page.getByLabel("Remind me to").fill("Pack the tablet");
  await page.getByRole("button", { name: "Save reminder" }).click();
  await expect(page.getByRole("checkbox", { name: /Pack the tablet/ })).toBeVisible();
  const seen = await rest<{ reminders: Reminder[] }>(request, demo, "therapist", "/reminders");
  expect(seen.reminders.map((one) => one.title)).not.toContain("Pack the tablet");
  await page.getByRole("button", { name: "Delete reminder Pack the tablet" }).click();
  await expect(page.getByRole("checkbox", { name: /Pack the tablet/ })).toHaveCount(0);
});

test("People is one list, and a row opens the person", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page } = await person(browser, demo, "therapist");
  await page.goto("/portal/patients");
  await expect(page.getByRole("grid")).toHaveCount(0);
  await page.getByRole("link", { name: /^Jordan Vale/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Jordan Vale" })).toBeVisible();
  await expect(page.getByRole("tab")).toHaveText(["Overview", "Visits", "Notes"]);
});
