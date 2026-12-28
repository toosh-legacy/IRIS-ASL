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
  // The call as events with a name, as a clock, and as a line.
  await expect(side.getByRole("list", { name: /^Events/ })).toContainText(/A colleague shared the slides ahead of time\s*Relieved/);
  await side.getByRole("radio", { name: "Clock" }).check();
  await expect(side.getByRole("img", { name: /^Clock of \d+ minutes.*A colleague shared the slides ahead of time: Relieved/ })).toBeVisible();
  await axe(page);
  await side.getByRole("radio", { name: "Line" }).check();
  await expect(side.getByRole("img", { name: /^Feelings in order: Relieved/ })).toBeVisible();
  // How the call is going, as it goes: a count, what it is around, and the last visit beside it.
  await expect(side.getByRole("region", { name: "What the feelings are around" })).toContainText("Slides: 0 unpleasant, 1 pleasant");
  await expect(side.getByRole("region", { name: /^Beside the last visit/ }).getByRole("listitem")).toHaveCount(2);
  await heard(therapist, "everyone would stare at me");
  await expect(side.getByRole("region", { name: "This call" })).toContainText(/Pleasant and unpleasant feelings about equally|Mostly|Turning/);
  await expect(side.getByRole("region", { name: "What the feelings are around" })).toContainText("Interpreter: 1 unpleasant");
  await expect(side).not.toContainText("%");
  // Pressing it opens the visits before.
  await feeling.click();
  const history = meeting.history(page);
  await expect(history.getByRole("list", { name: /^The last \d+ visits$/ }).getByRole("listitem")).not.toHaveCount(0);
  // Each graph answers one question and shows the line behind it. None of it leads away from the call.
  await history.getByRole("radio", { name: "Feelings" }).check();
  await history.getByRole("button", { name: /^Left out or unseen/ }).click();
  await expect(history.getByRole("list", { name: "Last time: left out or unseen" })).toContainText("“");
  await axe(page);
  await history.getByRole("radio", { name: "Themes" }).check();
  // This short history has no matter that came back. Saying so beats drawing a pattern from one visit.
  const themes = history.getByRole("list", { name: "What feelings were around" });
  await expect(themes.or(history.getByText("Nothing has come up with a feeling in more than one visit yet."))).toBeVisible();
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
