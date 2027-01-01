import { axe, call, expect, heard, join, launch, meeting, person, rest, test, transcripts } from "./helpers";
import type { Evidence } from "../lib/types";

const RELIEF = "Today I felt relieved because a colleague shared the slides ahead of time.";

test("one person joins, and the whole call runs by itself through to the review", async ({ browser, request }) => {
  test.setTimeout(process.env.CI ? 180_000 : 75_000);
  const demo = await launch(request);
  const therapist = await person(browser, demo, "therapist");
  const { page } = therapist;
  await join(therapist, demo);

  // Nobody pressed anything, and nobody else is here.
  await expect(page.locator("[data-utterance-id]").first()).toBeVisible();
  await expect(page.getByText("Simulated for this demo")).toBeVisible();
  await expect(page.getByRole("button", { name: /start captions|transcript|confirm|approve|correct/i })).toHaveCount(0);
  await heard(therapist, RELIEF);
  expect(new Set(transcripts(therapist).map((line) => line.speaker))).toEqual(new Set(["client", "therapist"]));
  // Words arrive a few at a time and settle in place.
  const id = transcripts(therapist).find((line) => line.text === RELIEF)!.utterance_id;
  const growth = transcripts(therapist).filter((line) => line.utterance_id === id);
  expect(growth[0].state).toBe("provisional");
  expect(growth[0].text.length).toBeLessThan(RELIEF.length);
  expect(growth.at(-1)!.state).toBe("settled");

  // The feeling, live, with the call as a graph.
  const side = meeting.insights(page);
  const feeling = side.getByRole("button", { name: /^Feeling now/ });
  await expect(feeling).toContainText("Relieved");
  // The call as a clock. The newest part is open: what it was about, and the words.
  const part = (name: string) => side.getByRole("button", { name: new RegExp(`^\\d+, .*${name}`) });
  const now = side.getByRole("region", { name: "This call" });
  await expect(side.getByRole("group", { name: /^Clock of \d+ minutes/ })).toBeVisible();
  await expect(part("A colleague shared the slides ahead of time: Relieved")).toHaveAttribute("aria-pressed", "true");
  await expect(now).toContainText(`“${RELIEF}”`);
  await axe(page);
  await heard(therapist, "everyone would stare at me");
  // A part that was chosen stays open while the call goes on, until the latest is asked for.
  await expect(part("Relieved")).toHaveAttribute("aria-pressed", "false");
  await part("Relieved").click();
  await expect(now).toContainText(`“${RELIEF}”`);
  await now.getByRole("button", { name: "Latest" }).click();
  await expect(now).not.toContainText(`“${RELIEF}”`);
  await side.getByRole("radio", { name: "Line" }).check();
  await expect(side.getByRole("img", { name: /^Feelings in order: Relieved/ })).toBeVisible();
  await expect(now).toContainText(/Too early|Pleasant and unpleasant feelings about equally|Mostly|Turning/);
  await expect(side).not.toContainText("%");
  // Pressing it opens the visits before.
  await feeling.click();
  const history = meeting.history(page);
  // This short history has no matter that came back. Saying so beats drawing a pattern from one visit.
  await expect(history.getByRole("list", { name: /^Visits linked by/ }).or(history.getByText("Nothing has come up with a feeling in more than one visit yet."))).toBeVisible();
  await axe(page);
  await history.getByRole("radio", { name: "Progress" }).check();
  await expect(history.getByRole("list", { name: /^The last \d+ visits$/ }).getByRole("listitem")).not.toHaveCount(0);
  // Each graph answers one question and shows the line behind it. None of it leads away from the call.
  await history.getByRole("radio", { name: "Feelings" }).check();
  await history.getByRole("button", { name: /^Left out or unseen/ }).click();
  await expect(history.getByRole("list", { name: "Last time: left out or unseen" })).toContainText("“");
  await axe(page);
  await history.getByRole("radio", { name: "Wants" }).check();
  await axe(page);
  await expect(history.getByRole("link")).toHaveCount(0);
  await expect(history).not.toContainText("%");
  await history.getByRole("button", { name: "Close history" }).click();
  await expect(feeling).toBeVisible();
  const button = page.getByRole("button", { name: "Insights", exact: true });
  await button.click();
  await expect(side).toHaveCount(0);
  await button.click();
  await expect(feeling).toBeVisible();

  // Lines save themselves.
  const saved = () => rest<{ evidence: Evidence[] }>(request, demo, "therapist", `/clients/${demo.client_id}/evidence`);
  await expect.poll(async () => (await saved()).evidence.map((line) => line.text)).toContain(RELIEF);

  await meeting.end(page);
  await expect(page.getByRole("region", { name: "What was said" })).toContainText(RELIEF);
  const summary = page.getByRole("region", { name: "Summary" });
  await expect(summary).toContainText("Today I felt relieved");
  await summary.getByRole("button", { name: "Edit" }).click();
  await summary.getByRole("button", { name: "Add a line" }).click();
  await summary.getByRole("textbox").last().fill("Slides ahead of time helped.");
  // Approving at once must work, even while the saved version is still being loaded again.
  await page.route("**/summary", async (route) => {
    if (route.request().method() === "GET") await new Promise((done) => setTimeout(done, 1_500));
    await route.continue();
  });
  await summary.getByRole("button", { name: "Save" }).click();
  await expect(summary.getByRole("listitem").last()).toHaveText("Slides ahead of time helped.");
  await summary.getByRole("button", { name: "Approve" }).click();
  await expect(summary.getByRole("status")).toContainText(/^Approved \d/);
  expect(therapist.problems).toEqual([]);
});

test("both people see the same captions, and only the therapist gets insights", async ({ browser, request }) => {
  const { therapist, client } = await call(browser, request);
  await Promise.all([heard(client, RELIEF), heard(therapist, RELIEF)]);
  const ids = (who: typeof client) => new Set(transcripts(who).filter((line) => line.text === RELIEF).map((line) => line.utterance_id));
  // Two people in one demo must not start two conversations.
  expect(ids(client).size).toBe(1);
  expect(ids(therapist)).toEqual(ids(client));

  await expect(client.page.getByRole("button", { name: "Insights" })).toHaveCount(0);
  await expect(client.page.getByRole("complementary")).toHaveCount(0);
  const types = new Set<string>(client.frames.map((frame) => frame.type));
  for (const secret of ["context.updated", "retrieval.updated"]) expect([...types]).not.toContain(secret);
  for (const frame of client.frames) if (frame.type === "snapshot") expect(frame.therapist).toBeNull();
  expect([...client.problems, ...therapist.problems]).toEqual([]);
});

test("CC hides the captions and brings them back, and the call goes on", async ({ browser, request }) => {
  const demo = await launch(request);
  const client = await person(browser, demo, "client");
  const { page } = client;
  await join(client, demo);
  const cc = page.getByRole("button", { name: /^CC/ });
  await expect(cc).toHaveAttribute("aria-pressed", "true");
  await expect(meeting.captions(page)).toContainText(/\w/);
  await cc.click();
  await expect(meeting.captions(page)).toHaveCount(0);
  const count = transcripts(client).length;
  await expect.poll(() => transcripts(client).length).toBeGreaterThan(count);
  await cc.click();
  await expect(meeting.captions(page)).toContainText(/\w/);
});

test("captions stop when nobody is left, and go on for whoever stays", async ({ browser, request }) => {
  const { demo, therapist, client } = await call(browser, request);
  await expect(therapist.page.locator("[data-utterance-id]").first()).toBeVisible();
  await meeting.leave(client.page).click();
  await expect(client.page.getByRole("heading", { name: "You left the session" })).toBeVisible();
  // The conversation picks up where it was, so nothing is said twice.
  const settled = () => transcripts(therapist).filter((line) => line.state === "settled");
  const before = settled().length;
  await expect.poll(() => settled().length, { timeout: 20_000 }).toBeGreaterThan(before + 1);
  const said = new Map(settled().map((line) => [line.utterance_id, line.text]));
  expect(new Set(said.values()).size).toBe(said.size);

  await therapist.page.getByRole("button", { name: "End", exact: true }).click();
  await therapist.page.getByRole("dialog").getByRole("button", { name: "Leave, and come back later" }).click();
  await expect(therapist.page.getByRole("heading", { name: "You left the session" })).toBeVisible();
  const lines = async () =>
    (await rest<{ transcripts: unknown[] }>(request, demo, "therapist", `/sessions/${demo.session_id}/transcript`)).transcripts.length;
  await therapist.page.waitForTimeout(1_500);
  const then = await lines();
  await therapist.page.waitForTimeout(3_000);
  expect(await lines()).toBe(then);
});
