import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { API, call, launch, meeting, person, rest } from "./helpers";
import type { Evidence } from "../lib/types";

const RELIEF = "Today I felt relieved because a colleague shared the slides ahead of time.";

test("withdrawing consent mid-session halts captions for both people", async ({ browser, request }) => {
  const { therapist, client } = await call(browser, request);
  await meeting.start(client.page).click();
  await expect(client.page.locator("[data-utterance-id]").first()).toBeVisible();
  await client.page.getByRole("button", { name: /allow captions$/ }).click();
  const sheet = client.page.getByRole("dialog", { name: "Your consent" });
  await sheet.getByRole("switch", { name: "Live processing" }).click();
  await sheet.getByRole("button", { name: "Save choices" }).click();
  await expect(sheet).toBeHidden();
  const events = therapist.frames.length;
  await client.page.waitForTimeout(1500);
  const late = therapist.frames.slice(events).filter((f) => f.type === "transcript.updated");
  expect(late).toEqual([]);
});

test("a deleted line disappears from both screens, the server and the log", async ({ browser, request }) => {
  const { demo, therapist, client } = await call(browser, request);
  await meeting.start(client.page).click();
  const line = meeting.settled(client.page, RELIEF);
  await line.getByRole("button", { name: "Confirm" }).click();
  await expect(line).toContainText("Saved to approved history");
  await line.getByRole("button", { name: "More actions" }).click();
  await line.getByRole("button", { name: "Delete", exact: true }).click();
  await line.getByRole("button", { name: "Delete for good" }).click();
  for (const { page } of [client, therapist]) await expect(meeting.line(page, RELIEF)).toHaveCount(0);
  await expect(meeting.insights(therapist.page)).not.toContainText("a colleague shared the slides");
  const { evidence } = await rest<{ evidence: Evidence[] }>(request, demo, "therapist", `/clients/${demo.client_id}/evidence`);
  expect(evidence.map((e) => e.text)).not.toContain(RELIEF);
  const log = process.env.E2E_API_LOG;
  if (log) expect(readFileSync(log, "utf8")).not.toMatch(/relieved|colleague|slides/i);
});

test("a signed search cancelled while starting never comes back", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page, context } = await person(browser, demo, "therapist");
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await context.route(`${API}/**/query-captures`, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/history");
  const toggle = page.getByRole("button", { name: "Sign a search" });
  await toggle.click();
  await page.getByRole("button", { name: "Agree and start" }).click();
  await expect(page.getByText("Starting recognition")).toBeVisible();
  await toggle.click();
  const deleted = page.waitForRequest((r) => r.method() === "DELETE" && r.url().includes("/query-captures/"));
  release();
  await deleted;
  await page.waitForTimeout(500);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});

test("words from the captions are shown as text, never as markup", async ({ browser, request }) => {
  const { therapist, client } = await call(browser, request);
  await meeting.start(client.page).click();
  const line = meeting.settled(client.page, RELIEF);
  await line.getByRole("button", { name: "Correct" }).click();
  const attack = 'I felt calm <img src=x onerror="window.hacked=1"> [link](javascript:alert(1))';
  await client.page.getByRole("textbox", { name: "Corrected text" }).fill(attack);
  await client.page.getByRole("button", { name: "Save correction" }).click();
  for (const { page } of [client, therapist]) {
    await expect(meeting.line(page, attack)).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { hacked?: number }).hacked)).toBeUndefined();
  }
});
