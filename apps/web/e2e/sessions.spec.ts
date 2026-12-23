import { expect, test } from "@playwright/test";
import { axe, join, launch, noOverflow, person, rest } from "./helpers";

test("a therapist opens a session and the signer joins it, with no demo launch or shared link", async ({
  browser,
  request,
}) => {
  const demo = await launch(request);
  const [therapist, client] = await Promise.all([
    person(browser, demo, "therapist"),
    person(browser, demo, "client", { viewport: { width: 390, height: 844 } }),
  ]);
  await Promise.all([therapist.page.goto("/history"), client.page.goto("/history")]);
  await expect(client.page.getByRole("link", { name: "Join Session 4" })).toBeVisible();
  await Promise.all([axe(therapist.page), axe(client.page), noOverflow(client.page)]);

  await therapist.page.getByRole("button", { name: "New session" }).click();
  await expect(therapist.page).toHaveURL(/\/setup\?session=/);
  const id = new URL(therapist.page.url()).searchParams.get("session")!;
  expect(id).not.toBe(demo.session_id);

  // The signer's page finds it without a reload.
  await client.page.getByRole("link", { name: "Join Session 5" }).click({ timeout: 15_000 });
  await expect(client.page).toHaveURL(new RegExp(`/setup\\?session=${id}`));

  const fresh = { ...demo, session_id: id };
  await Promise.all([join(therapist, fresh), join(client, fresh)]);
  const { participants } = await rest<{ participants: { online: boolean }[] }>(
    request,
    fresh,
    "therapist",
    `/sessions/${id}`,
  );
  expect(participants.map((p) => p.online)).toEqual([true, true]);
  expect([...therapist.problems, ...client.problems]).toEqual([]);
});

test("sign-in offers the demo only when this server has it", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("link", { name: "Start the fictional demo" })).toBeVisible();
  await page.route("**/api/config", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), demo_available: false } });
  });
  const config = page.waitForResponse("**/api/config");
  await page.reload();
  await config;
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Start the fictional demo" })).toHaveCount(0);
});
