import { readFileSync } from "node:fs";
import { API, call, expect, heard, meeting, rest, test, transcripts } from "./helpers";
import type { Evidence } from "../lib/types";

const RELIEF = "Today I felt relieved because a colleague shared the slides ahead of time.";

test("a deleted line disappears from both browsers, the server and the log", async ({ browser, request }) => {
  const { demo, therapist, client } = await call(browser, request);
  await heard(client, RELIEF);
  const { utterance_id } = transcripts(client).find((line) => line.text === RELIEF)!;
  const evidence = async () =>
    (await rest<{ evidence: Evidence[] }>(request, demo, "therapist", `/clients/${demo.client_id}/evidence`)).evidence.map((line) => line.text);
  await expect.poll(evidence).toContain(RELIEF);
  const removed = await request.delete(`${API}/api/utterances/${utterance_id}`, {
    headers: { Authorization: `Bearer ${demo.client.token}` },
  });
  expect(removed.ok(), await removed.text()).toBe(true);
  for (const { page } of [client, therapist]) await expect(meeting.line(page, RELIEF)).toHaveCount(0);
  await expect(meeting.insights(therapist.page)).not.toContainText("a colleague shared the slides");
  expect(await evidence()).not.toContain(RELIEF);
  const log = process.env.E2E_API_LOG;
  if (log) expect(readFileSync(log, "utf8")).not.toMatch(/relieved|colleague|slides/i);
});

test("words are shown as text, never as markup", async ({ browser, request }) => {
  const { demo, therapist, client } = await call(browser, request);
  await heard(client, RELIEF);
  const line = transcripts(client).findLast((one) => one.text === RELIEF)!;
  const attack = 'I felt calm <img src=x onerror="window.hacked=1"> [link](javascript:alert(1))';
  const changed = await request.patch(`${API}/api/utterances/${line.utterance_id}`, {
    headers: { Authorization: `Bearer ${demo.client.token}` },
    data: { action: "correct", text: attack, expected_revision: line.revision },
  });
  expect(changed.ok(), await changed.text()).toBe(true);
  await meeting.end(therapist.page);
  await expect(therapist.page.getByRole("region", { name: "What was said" })).toContainText(attack);
  for (const { page } of [client, therapist])
    expect(await page.evaluate(() => (window as unknown as { hacked?: number }).hacked)).toBeUndefined();
});
