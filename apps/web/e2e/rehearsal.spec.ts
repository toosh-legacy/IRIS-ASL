import path from "node:path";
import type { Page } from "@playwright/test";
import { expect, meeting, setup, test } from "./helpers";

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
  test.setTimeout(150_000);
  const problems: string[] = [];
  context.on("weberror", (error) => problems.push(error.error().message));

  // Before recording.
  await patient.goto("/");
  await shot(patient, "01-entrance");
  await patient.getByRole("radio", { name: "I'm a patient" }).check();
  await patient.getByRole("button", { name: "Start over with a fresh demo" }).click();
  await expect(patient).toHaveURL(/\/portal$/);
  const opened = context.waitForEvent("page");
  await patient.getByRole("button", { name: /Open Dr\. Mara Ellison.s side in a new tab/ }).click();
  const therapist = await opened;
  await expect(therapist.getByRole("heading", { name: "Hello, Dr. Mara Ellison" })).toBeVisible();
  await therapist.getByRole("grid").getByText("Jordan Vale").first().waitFor();
  await shot(patient, "02-patient-home");
  await shot(therapist, "03-therapist-home");

  // Join call in both, and choose what is allowed.
  for (const [page, count] of [[patient, 3], [therapist, 2]] as const) {
    await page.getByRole("region", { name: "Next call" }).getByRole("button", { name: /Join call/ }).click();
    if (page === patient) await shot(page, "04-setup");
    await setup.open(page);
    const switches = page.getByRole("switch");
    await expect(switches).toHaveCount(count);
    for (const one of await switches.all()) await one.click();
    await setup.done(page);
    await setup.join(page).click();
  }

  // Captions, the reported feeling and the correction.
  await meeting.start(patient).click();
  await meeting.open(therapist, "Insights");
  const side = meeting.insights(therapist);
  await expect(side.getByRole("region", { name: "Reported feeling" })).toContainText("Relieved", { timeout: 30_000 });
  await expect(side.getByRole("region", { name: "Related experiences" })).toContainText(/slides|meeting/);
  await shot(therapist, "05-call-therapist");
  const wrong = meeting.settled(patient, "I stopped asking");
  await meeting.open(patient, "Transcript");
  await wrong.waitFor({ timeout: 40_000 });
  await wrong.getByRole("button", { name: /^correct/i }).click();
  await patient.getByRole("button", { name: /suggestion/i }).click();
  await patient.getByRole("button", { name: /save correction/i }).click();
  await expect(meeting.captions(therapist)).toContainText("I started asking");
  await shot(patient, "06-call-patient-corrected");

  // The patient stops, and only the patient can start again.
  // The suite plays the conversation five times faster than a person sees it, so on a slow machine it
  // can end first. Stopping itself is covered in journey.spec.ts.
  const stopped = await meeting.stop(patient).click({ timeout: 5_000 }).then(() => true, () => false);
  if (stopped) await expect(meeting.start(therapist)).toBeHidden();
  else await expect(patient.getByText("The simulated conversation has finished.")).toBeVisible();
  await shot(patient, "07-stopped");

  // Note, publish, leave, end.
  await side.getByRole("button", { name: "Note", exact: true }).click();
  await side.getByRole("textbox").first().fill("Ask for the slides early.");
  await side.getByRole("button", { name: /^(save|add) note/i }).click();
  await side.getByRole("button", { name: "Publish to patient" }).click();
  await expect(side.getByText("Published to patient")).toBeVisible();
  await meeting.end(therapist);
  await patient.getByRole("link", { name: "Back to your home page" }).click();
  await patient.getByRole("link", { name: "Shared with you" }).click();
  await expect(patient.getByRole("tabpanel")).toContainText("Ask for the slides early.");

  // The therapist's patient page.
  await therapist.goto("/portal/patients");
  await therapist.getByRole("button", { name: /^Jordan Vale/ }).click();
  await shot(therapist, "10-people");
  await therapist.getByRole("link", { name: "Open full history of Jordan Vale" }).click();
  await expect(therapist.getByRole("heading", { name: "How it has been going" })).toBeVisible();
  await shot(therapist, "08-patterns");
  await therapist.getByRole("tab", { name: "Connections" }).click();
  await expect(therapist.getByRole("heading", { name: "Records, topics and feelings" })).toBeVisible();
  await therapist.getByRole("link", { name: "Open every line in EvidenceChain" }).click();
  await expect(therapist.getByRole("button", { name: /fit/i })).toBeVisible();
  await shot(therapist, "09-graph");
  expect(problems).toEqual([]);
});
