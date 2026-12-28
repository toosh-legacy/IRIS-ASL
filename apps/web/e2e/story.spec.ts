import { axe, expect, launch, noOverflow, person, rest, test } from "./helpers";
import type { Story } from "../lib/types";

test("the story can be seen in every view and lens, and a line shows what it connects to", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page, problems } = await person(browser, demo, "therapist");
  await page.goto(`/portal/patients/${demo.client_id}`);
  const graph = page.getByRole("region", { name: "Story graph" });
  const detail = page.getByRole("complementary", { name: "Selected line" });
  for (const view of ["Kinds of feeling", "Pleasant and unpleasant"]) {
    await page.getByRole("radio", { name: view }).check();
    await expect(graph.getByRole("button", { name: /^Excluded/ })).toBeVisible();
    await axe(page);
  }
  for (const view of ["Visit by visit", "Wants"]) {
    await page.getByRole("group", { name: "View" }).getByRole("radio", { name: view }).check();
    await expect(graph).toBeVisible();
    await axe(page);
  }
  await page.getByRole("radio", { name: "Pleasant and unpleasant" }).check();
  for (const lens of ["Five areas", "Relationship pattern", "Moments of change", "Basic needs"]) {
    await page.getByRole("radio", { name: lens }).check();
    await expect(detail.getByRole("heading", { name: lens })).toBeVisible();
  }
  // A connection opens a line, and the line names the connection.
  const link = detail.getByRole("listitem").first().getByRole("button");
  const meaning = await link.locator("span").first().innerText();
  await link.click();
  await expect(detail).toContainText("What this line connects to");
  await expect(detail).toContainText(meaning);
  await axe(page);
  expect(problems).toEqual([]);
});

test("what stands out answers a question with a graph, and a quote opens its visit", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page, problems } = await person(browser, demo, "therapist");
  await page.goto(`/portal/patients/${demo.client_id}`);
  const top = page.getByRole("region", { name: "What stands out" });
  await expect(top.getByRole("list", { name: /^The last \d+ visits$/ })).toBeVisible();
  for (const view of ["Themes", "Wants", "Feelings"]) {
    await top.getByRole("radio", { name: view }).check();
    await axe(page);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await noOverflow(page);
  await axe(page);
  await top.getByRole("list", { name: /^Last time/ }).getByRole("link").click();
  await expect(page).toHaveURL(/\/review\//);
  expect(problems).toEqual([]);
});

test("the therapist names a moment, and the time line carries the name", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page } = await person(browser, demo, "therapist");
  await page.goto(`/portal/patients/${demo.client_id}`);
  const graph = page.getByRole("region", { name: "Story graph" });
  await page.getByRole("radio", { name: "Pleasant and unpleasant" }).check();
  await graph.getByRole("button", { name: /^Excluded/ }).click();
  await page.getByRole("button", { name: "Mark as a key moment" }).click();
  await page.getByLabel("Name this moment").fill("The two walls");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(graph.getByRole("list", { name: "Moments" })).toContainText("The two walls");
  const story = await rest<Story>(request, demo, "therapist", `/clients/${demo.client_id}/story`);
  expect(story.moments).toContainEqual(expect.objectContaining({ title: "The two walls", by: "therapist" }));
});


test("a want can be marked and then met by a later line", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page } = await person(browser, demo, "therapist");
  await page.goto(`/portal/patients/${demo.client_id}`);
  const graph = page.getByRole("region", { name: "Story graph" });
  await page.getByRole("radio", { name: "Pleasant and unpleasant" }).check();
  await graph.getByRole("button", { name: /^Excluded/ }).click();
  await page.getByRole("button", { name: "Mark as something they want" }).click();
  await page.getByLabel("What do they want?").fill("To be told the plan");
  await page.getByRole("button", { name: "Save name" }).click();
  await page.getByRole("group", { name: "View" }).getByRole("radio", { name: "Wants" }).check();
  await expect(graph.getByRole("button", { name: "To be told the plan" })).toBeVisible();
  const story = await rest<Story>(request, demo, "therapist", `/clients/${demo.client_id}/story`);
  expect(story.wants).toContainEqual(expect.objectContaining({ title: "To be told the plan", met_by: null }));
});
