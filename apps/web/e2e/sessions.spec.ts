import { expect, test } from "./helpers";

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
