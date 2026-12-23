import { expect, test } from "@playwright/test";
import { API, call, launch, meeting, person, setup, setupPath } from "./helpers";

test("landing opens both views from one fictional demo", async ({ page, context }) => {
  await page.goto("/");
  await expect(page.getByRole("main")).toContainText(/fixture mode|simulated/i);
  await expect(page.getByRole("main")).toContainText(/not for clinical use/i);
  await page.getByRole("button", { name: "Start the fictional demo" }).first().click();
  const openSigner = page.getByRole("button", { name: "Open the signer's view" });
  await expect(openSigner).toBeFocused();
  const [signer] = await Promise.all([context.waitForEvent("page"), page.keyboard.press("Enter")]);
  await expect(signer).toHaveURL(/\/setup/);
  await page.getByRole("button", { name: "Continue as the therapist" }).click();
  await expect(page).toHaveURL(/\/setup/);
  const role = (tab: typeof page) =>
    tab.evaluate(() => JSON.parse(sessionStorage.getItem("signmind.identity") ?? "{}").user?.role);
  expect([await role(page), await role(signer)]).toEqual(["therapist", "client"]);
  expect(page.url() + signer.url()).not.toContain("token");
  await expect(page.getByRole("switch", { name: "Live processing" })).not.toBeChecked();
});

test("nothing starts before consent, and refusing it stops captions", async ({ browser, request }) => {
  const demo = await launch(request);
  const client = await person(browser, demo, "client");
  await client.page.goto(setupPath(demo));
  await expect(setup.consent(client.page, "Live processing")).not.toBeChecked();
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
  for (const path of ["/", setupPath(demo), "/history", `/graph/${demo.client_id}`, `/review/${demo.session_id}`]) {
    await therapist.page.goto(path);
    await expect(therapist.page.locator("body")).toContainText(/can.t reach|not running|not answering|unavailable/i);
  }
  await expect(therapist.page.locator("body")).not.toContainText("Relieved");
});

test("a client cannot open the therapist's pages", async ({ browser, request }) => {
  const { demo, client } = await call(browser, request);
  await client.page.goto(`/graph/${demo.client_id}`);
  await expect(client.page.locator("body")).toContainText(/therapist/i);
  await expect(client.page.locator("body")).not.toContainText("Excluded");
  await client.page.goto(`/review/${demo.session_id}`);
  await expect(client.page.getByRole("button", { name: "Approve summary" })).toHaveCount(0);
  await client.page.goto(`/session/${demo.session_id}`);
  await expect(meeting.insights(client.page)).toHaveCount(0);
});
