import { call, expect, meeting, rest, test, transcripts } from "./helpers";
import type { Evidence, Graph, SessionState } from "../lib/types";

const RELIEF = "Today I felt relieved because a colleague shared the slides ahead of time.";
const STOPPED = "I stopped asking for the slides early.";
const STARTED = "I started asking for the slides early.";

test("a session from captions to corrected, approved evidence", async ({ browser, request }) => {
  test.setTimeout(process.env.CI ? 180_000 : 75_000);
  const { demo, therapist, client } = await call(browser, request);
  await meeting.start(client.page).click();
  await meeting.start(therapist.page).click();

  // Captions reach both people and settle in place.
  for (const { page } of [client, therapist]) {
    await expect(meeting.settled(page, RELIEF)).toBeVisible();
    await expect(meeting.line(page, RELIEF)).toHaveCount(1);
  }
  const relief = transcripts(client).filter((t) => t.text === RELIEF);
  const states = transcripts(client)
    .filter((t) => t.utterance_id === relief[0].utterance_id)
    .map((t) => t.state);
  expect(states[0]).toBe("provisional");
  expect(states.at(-1)).toBe("settled");

  // The therapist sees the reported feeling with its time and its source.
  await meeting.open(therapist.page, "Insights");
  const side = meeting.insights(therapist.page);
  const feeling = side.getByRole("region", { name: "Reported feeling" });
  await expect(feeling).toContainText("Relieved");
  await expect(feeling).toContainText(/today/i);
  await expect(feeling).not.toContainText("%");
  const related = side.getByRole("region", { name: "Related experiences" });
  await expect(related).toContainText(/worried before the team meeting|felt excluded|stopped attending/);
  await expect(side).not.toContainText(/vacation/i);
  await feeling.getByRole("button", { name: /open source/i }).first().click();
  const drawer = therapist.page.getByRole("dialog", { name: "Source" });
  await expect(drawer).toContainText(RELIEF);
  await expect(drawer).toContainText(/source clip not retained/i);
  await therapist.page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();

  // The client fixes the misread line, and what was derived from it follows.
  const wrong = meeting.line(client.page, STOPPED);
  await expect(meeting.settled(client.page, STOPPED)).toBeVisible();
  const id = await wrong.getAttribute("data-utterance-id");
  const sessionGraph = () => rest<Graph>(request, demo, "therapist", `/sessions/${demo.session_id}/graph`);
  await expect.poll(async () => JSON.stringify(await sessionGraph())).toContain(STOPPED);
  await wrong.getByRole("button", { name: /^correct/i }).click();
  const editor = client.page.getByRole("textbox", { name: /corrected text/i });
  await editor.fill(STARTED);
  await client.page.getByRole("button", { name: /save correction/i }).click();
  for (const { page } of [client, therapist]) {
    await expect(meeting.line(page, STARTED)).toHaveAttribute("data-utterance-id", id!);
    await expect(meeting.line(page, STOPPED)).toHaveCount(0);
  }
  await expect.poll(async () => JSON.stringify(await sessionGraph())).toContain(STARTED);
  expect(JSON.stringify(await sessionGraph())).not.toContain(STOPPED);

  // Confirming saves it as approved evidence.
  await meeting.line(client.page, RELIEF).getByRole("button", { name: /^confirm/i }).click();
  await expect(meeting.line(therapist.page, RELIEF)).toContainText(/confirmed/i);
  const evidence = () =>
    rest<{ evidence: Evidence[] }>(request, demo, "therapist", `/clients/${demo.client_id}/evidence`);
  await expect.poll(async () => (await evidence()).evidence.map((e) => e.text)).toContain(RELIEF);

  // No line is ever shown twice.
  const ids = await client.page.locator("[data-utterance-id]").evaluateAll((all) =>
    all.map((e) => e.getAttribute("data-utterance-id")),
  );
  expect(new Set(ids).size).toBe(ids.length);

  // The client's browser never received anything private to the therapist.
  const types = new Set(client.frames.map((f) => f.type));
  for (const secret of ["context.updated", "retrieval.updated", "graph.updated"]) expect([...types]).not.toContain(secret);
  for (const f of client.frames) if (f.type === "snapshot") expect(f.therapist).toBeNull();
  await expect(meeting.insights(client.page)).toHaveCount(0);

  // Note, end, review.
  await side.getByRole("button", { name: "Note", exact: true }).click();
  const note = side.getByRole("region", { name: "Session note" });
  await note.getByRole("textbox").first().fill("Slides ahead of time helped.");
  await note.getByRole("button", { name: /^(save|add) note/i }).click();
  await expect(note).toContainText("Slides ahead of time helped.");
  await meeting.end(therapist.page);
  await therapist.page.goto(`/review/${demo.session_id}`);
  const review = therapist.page.getByRole("main");
  await expect(review).toContainText(RELIEF);
  await expect(review).toContainText("Slides ahead of time helped.");
  // Unreviewed lines may still be waiting for the signer, but never reach the summary.
  const summary = review.getByRole("region", { name: "Session summary" });
  await expect(summary).toContainText("Today I felt relieved");
  await expect(summary).not.toContainText("My colleague was nervous");
  await review.getByRole("button", { name: "Approve summary" }).click();
  await expect(summary.getByRole("status")).toContainText(/^Approved \d/);

  expect([...client.problems, ...therapist.problems]).toEqual([]);
});

test("either person can stop, and only that person can start again", async ({ browser, request }) => {
  const { therapist, client } = await call(browser, request);
  await meeting.start(client.page).click();
  await meeting.start(therapist.page).click();
  await expect(client.page.locator("[data-utterance-id]").first()).toBeVisible();

  await meeting.stop(therapist.page).click();
  await expect(meeting.stop(client.page)).toBeHidden();
  const count = transcripts(client).length;
  await client.page.waitForTimeout(1500);
  expect(transcripts(client).length).toBe(count);
  // The client is told who stopped and cannot override it.
  await expect(client.page.getByRole("main")).toContainText(/Mara Ellison (stopped|paused)/i);
  await expect(meeting.start(client.page).and(client.page.locator(":enabled:not([aria-disabled=true])"))).toHaveCount(0);

  await meeting.start(therapist.page).click();
  await expect(meeting.start(client.page)).toBeEnabled();
  await meeting.start(client.page).click();
  await expect.poll(() => transcripts(client).length).toBeGreaterThan(count);
});

test("leaving stops the signer's captions at once, and a double-click on Start does not stop them", async ({
  browser,
  request,
}) => {
  const { demo, therapist, client } = await call(browser, request);
  await meeting.start(client.page).dblclick();
  await expect(therapist.page.locator("[data-utterance-id]").first()).toBeVisible();
  await expect(meeting.stop(client.page)).toBeEnabled();

  await meeting.leave(client.page).click();
  await expect(client.page.getByRole("heading", { name: "You left the session" })).toBeVisible();
  await expect(meeting.stop(therapist.page)).toBeHidden();
  const count = transcripts(therapist).length;
  await therapist.page.waitForTimeout(1500);
  expect(transcripts(therapist).length).toBe(count);
  const { processing_hold } = await rest<SessionState>(request, demo, "therapist", `/sessions/${demo.session_id}`);
  expect(processing_hold).toBeNull();
});

test("after the session the signer can still check lines, and close a past session to the therapist", async ({
  browser,
  request,
}) => {
  const { demo, therapist, client } = await call(browser, request);
  await meeting.start(client.page).click();
  await meeting.settled(client.page, "relieved because").waitFor();
  await meeting.end(therapist.page);
  await client.page.getByRole("link", { name: "Check your lines" }).click();
  // Leaving the page at once would cut the save off on a slow machine.
  const saved = client.page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().includes("/utterances/"));
  await client.page.getByRole("button", { name: /^Confirm/ }).first().click();
  expect((await saved).ok()).toBe(true);
  await client.page.goto("/history");
  await expect(client.page.getByRole("main")).toContainText("I felt relieved because");

  await client.page.getByRole("switch", { name: "My therapist can look back at Session 2" }).click();
  const seen = async () => {
    const { evidence } = await rest<{ evidence: Evidence[] }>(request, demo, "therapist", `/clients/${demo.client_id}/evidence`);
    return [...new Set(evidence.map((line) => line.session_label))];
  };
  await expect.poll(seen).toEqual(["Session 1", "Session 3", "Session 4"]);
});
