import { API, call, expect, launch, meeting, person, setupPath, test } from "./helpers";

test("nothing starts before someone joins, and joining says what it allows", async ({ browser, request }) => {
  const demo = await launch(request);
  const client = await person(browser, demo, "client");
  await client.page.goto(setupPath(demo));
  await expect(client.page.getByText(/By joining, you agree/)).toBeVisible();
  await expect(client.page.getByRole("switch")).toHaveCount(0);
  const refused = await request.post(`${API}/api/sessions/${demo.session_id}/recognition/start`, {
    data: {},
    headers: { Authorization: `Bearer ${demo.client.token}` },
  });
  expect(refused.status()).toBe(403);
  expect((await refused.json()).error.code).toBe("consent_required");
});

test("an unreachable server is reported and nothing is invented", async ({ browser, request }) => {
  const demo = await launch(request);
  const therapist = await person(browser, demo, "therapist");
  await therapist.context.route(`${API}/**`, (route) => route.abort());
  for (const path of ["/", "/portal", `/portal/patients/${demo.client_id}`, setupPath(demo), `/review/${demo.session_id}`]) {
    await therapist.page.goto(path);
    await expect(therapist.page.locator("body")).toContainText(/can.t reach|not running|not answering|unavailable/i);
  }
  await expect(therapist.page.locator("body")).not.toContainText("Relieved");
});

test("a client cannot open the therapist's pages", async ({ browser, request }) => {
  const { demo, client } = await call(browser, request);
  await client.page.goto(`/portal/patients/${demo.client_id}`);
  await expect(client.page.locator("body")).toContainText(/therapist/i);
  await expect(client.page.locator("body")).not.toContainText("Excluded");
  await client.page.goto(`/review/${demo.session_id}`);
  await expect(client.page.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await client.page.goto(`/session/${demo.session_id}`);
  await expect(meeting.insights(client.page)).toHaveCount(0);
});
