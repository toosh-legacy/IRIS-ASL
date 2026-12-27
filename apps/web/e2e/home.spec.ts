import { expect, test } from "./helpers";

test("the front page says what this is, shows its sources and leads to signing in", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Therapy that sees what you say.");
  await expect(page.getByRole("img", { name: /mascot/ })).toBeVisible();
  // Each number carries a link to where it was read.
  const problem = page.getByRole("region", { name: /Many Deaf people need support/ });
  await expect(problem.getByRole("link")).toHaveCount(3);
  await expect(page.getByRole("region", { name: "Contact us" }).getByRole("link")).toHaveAttribute("href", /^mailto:/);
  await page.getByRole("banner").getByRole("link", { name: "Get Started" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  await page.getByRole("button", { name: "Enter as a therapist" }).click();
  await expect(page.getByRole("heading", { name: "Hello, Dr. Mara Ellison" })).toBeVisible();
});
