import path from "node:path";
import type { Page } from "@playwright/test";
import { expect, meeting, test } from "./helpers";

/**
 * docs/DEMO.md, step by step, through the buttons it names. If this fails, the demo script is wrong.
 * With DEMO_SHOTS=<folder> it also takes the pictures in docs/screenshots.
 */
const folder = process.env.DEMO_SHOTS;
const shot = async (page: Page, name: string) => {
  if (!folder) return;
  await page.waitForTimeout(600); // let a fade finish
  await page.screenshot({ path: path.join(folder, `${name}.png`) });
};

test("the demo script works as it is written", async ({ page: patient, context }) => {
  test.setTimeout(240_000);
  const problems: string[] = [];
  context.on("weberror", (error) => problems.push(error.error().message));

  // Before recording.
  await patient.goto("/");
  await shot(patient, "01-entrance");
  await patient.getByRole("button", { name: "Start over with a fresh demo" }).click();
  await expect(patient).toHaveURL(/\/portal$/);
  const opened = context.waitForEvent("page");
  await patient.getByRole("button", { name: /open Dr\. Mara Ellison.s side too/ }).click();
  const therapist = await opened;
  await expect(therapist.getByRole("heading", { name: "Hello, Dr. Mara Ellison" })).toBeVisible();
  await therapist.getByRole("grid").getByText("Jordan").first().waitFor();
  await shot(patient, "02-patient-home");
  await shot(therapist, "03-therapist-home");

  // Joining is all it takes. The first one in starts the conversation.
  for (const page of [therapist, patient]) {
    await page.getByRole("region", { name: "Next call" }).getByRole("button", { name: /Join call/ }).click();
    await page.getByRole("button", { name: "Join", exact: true }).waitFor();
    if (page === therapist) await shot(page, "04-setup");
    await page.getByRole("button", { name: "Join", exact: true }).click();
  }
  const feeling = meeting.insights(therapist).getByRole("button", { name: /^Feeling now/ });
  // The first feeling ends 29 seconds in, at the pace people talk.
  await expect(feeling).not.toContainText("Listening", { timeout: 60_000 });
  // For the picture, a call with more to show.
  if (process.env.DEMO_SHOTS) await expect(feeling).toContainText("Frustrated", { timeout: 120_000 });
  await shot(therapist, "05-call-therapist");
  await feeling.click();
  const history = meeting.history(therapist);
  await expect(history.getByRole("list", { name: /^The last \d+ visits$/ })).toBeVisible();
  await history.getByRole("radio", { name: "Themes" }).check();
  await shot(therapist, "06-call-history");
  await expect(patient.getByRole("button", { name: "Insights" })).toHaveCount(0);
  await expect(meeting.captions(patient)).toContainText(/\w/);
  await shot(patient, "07-call-patient");

  // End, note, share.
  await meeting.end(therapist);
  const notes = therapist.getByRole("region", { name: "Your notes" });
  await notes.getByRole("textbox").first().fill("Ask for the slides early.");
  await notes.getByRole("button", { name: "Save note" }).click();
  await notes.getByRole("button", { name: "Share with patient" }).click();
  await expect(notes.getByText("Shared with patient")).toBeVisible();
  await expect(therapist.getByRole("region", { name: "What Jordan felt, and about what" })).toBeVisible();
  await therapist.evaluate(() => window.scrollTo(0, 0));
  await shot(therapist, "08-review");
  await patient.getByRole("link", { name: "Back to your home page" }).click();
  await patient.getByRole("link", { name: "Shared with you" }).click();
  await expect(patient.getByRole("tabpanel")).toContainText("Ask for the slides early.");

  await therapist.getByRole("link", { name: "People" }).click();
  await therapist.getByRole("link", { name: /^Jordan Vale/ }).waitFor();
  await shot(therapist, "09-people");
  await therapist.getByRole("link", { name: /^Jordan Vale/ }).click();
  await expect(therapist.getByRole("region", { name: "Story graph" })).toBeVisible();
  await shot(therapist, "10-patient");
  expect(problems).toEqual([]);
});
