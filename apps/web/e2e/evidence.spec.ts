import { expect, test } from "@playwright/test";
import { launch, person } from "./helpers";

test("the graph opens onto exact sources and has a list alternative", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page, problems } = await person(browser, demo, "therapist");
  await page.goto(`/graph/${demo.client_id}`);
  await expect(page.getByRole("main")).toContainText("Workplace communication");
  await expect(page.getByRole("main")).not.toContainText(/vacation/i);
  await page.getByRole("button", { name: "List view" }).click();
  await page
    .getByRole("listitem")
    .filter({ hasNot: page.getByRole("listitem"), hasText: "I felt excluded when I could not see the materials" })
    .getByRole("button", { name: /^open source for/i })
    .click();
  const drawer = page.getByRole("dialog", { name: "Source" });
  await expect(drawer).toContainText("I felt excluded when I could not see the materials");
  await expect(drawer).toContainText("Session 2");
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  expect(problems).toEqual([]);
});

test("history search finds approved records by typing and by a simulated signed question", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page } = await person(browser, demo, "therapist");
  await page.goto("/history");
  await page.getByRole("textbox", { name: "Search approved records" }).or(page.getByRole("searchbox")).fill("excluded materials interpreter");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("main")).toContainText("I felt excluded when I could not see");
  await expect(page.getByRole("main")).not.toContainText(/vacation/i);

  await page.reload();
  await page.getByRole("button", { name: "Sign a search" }).click();
  await page.getByRole("button", { name: "Agree and start" }).click();
  const question = page.getByRole("textbox", { name: "Your question" });
  await expect(question).toHaveValue("When did I feel left out of meetings?");
  // Nothing is searched until the person has read it and agreed.
  await expect(page.getByRole("main")).not.toContainText("I felt excluded when I could not see");
  await page.getByRole("button", { name: "Use this question" }).click();
  await expect(page.getByRole("main")).toContainText("I felt excluded when I could not see");
});
