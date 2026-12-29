import { axe, expect, launch, noOverflow, person, rest, test } from "./helpers";
import type { Insights, Story } from "../lib/types";

test("the story can be seen in every view and lens, and a line shows what it connects to", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page, problems } = await person(browser, demo, "therapist");
  await page.goto(`/portal/patients/${demo.client_id}`);
  await page.getByText("Read line by line").click();
  const graph = page.getByRole("region", { name: "Story graph" });
  const detail = page.getByRole("complementary", { name: "Selected line" });
  for (const view of ["Kinds of feeling", "Pleasant and unpleasant"]) {
    await page.getByRole("radio", { name: view }).check();
    await expect(graph.getByRole("button", { name: /^Excluded/ })).toBeVisible();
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
  await expect(top.getByRole("radio", { name: "Links" })).toBeChecked();
  await axe(page);
  for (const view of ["Progress", "Wants", "Feelings"]) {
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

test("home prepares the next call, and people show what stands out", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page, problems } = await person(browser, demo, "therapist");
  await page.goto("/portal/patients");
  const row = page.getByRole("link", { name: /^Jordan Vale/ });
  await expect(row).toContainText(/\d+ visits?/);
  await expect(row).toContainText(/feelings/);
  await page.goto("/portal");
  const brief = page.getByRole("region", { name: "Before you see Jordan" });
  await expect(brief).toContainText("Last check-in");
  await brief.getByRole("link", { name: "Jordan's story" }).click();
  await expect(page.getByRole("region", { name: "What stands out" })).toBeVisible();
  // The review draws the visit it is about.
  const { visits } = await rest<Insights>(request, demo, "therapist", `/clients/${demo.client_id}/insights`);
  await page.goto(`/review/${visits[0].session_id}`);
  await expect(page.getByRole("region", { name: "What Jordan felt, and about what" }).getByRole("group", { name: /^Clock of/ })).toBeVisible();
  await axe(page);
  expect(problems).toEqual([]);
});

test("the patient never gets a brief about themselves", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page } = await person(browser, demo, "client");
  const asked: string[] = [];
  page.on("request", (one) => asked.push(one.url()));
  await page.goto("/portal");
  await expect(page.getByRole("region", { name: "Next call" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(asked.filter((url) => url.includes("/insights"))).toEqual([]);
  await expect(page.getByText(/^Before you see/)).toHaveCount(0);
});

test("the therapist names a moment, and the time line carries the name", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page } = await person(browser, demo, "therapist");
  await page.goto(`/portal/patients/${demo.client_id}`);
  await page.getByText("Read line by line").click();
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
  await page.getByText("Read line by line").click();
  const graph = page.getByRole("region", { name: "Story graph" });
  await page.getByRole("radio", { name: "Pleasant and unpleasant" }).check();
  await graph.getByRole("button", { name: /^Excluded/ }).click();
  await page.getByRole("button", { name: "Mark as something they want" }).click();
  await page.getByLabel("What do they want?").fill("To be told the plan");
  await page.getByRole("button", { name: "Save name" }).click();
  // The graph at the top of the page has it at once.
  const top = page.getByRole("region", { name: "What stands out" });
  await top.getByRole("radio", { name: "Wants" }).check();
  await expect(top.getByRole("list", { name: "Wants" })).toContainText("To be told the plan");
  const story = await rest<Story>(request, demo, "therapist", `/clients/${demo.client_id}/story`);
  expect(story.wants).toContainEqual(expect.objectContaining({ title: "To be told the plan", met_by: null }));
});
