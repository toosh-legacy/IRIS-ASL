import { API, expect, join, launch, meeting, person, rest, test } from "./helpers";
import type { Meeting, PatientRecord } from "../lib/types";

test("two tabs, one door each, meet in the same call", async ({ page, context }) => {
  const enter = async (tab: typeof page, door: string) => {
    await tab.goto("/");
    await tab.getByRole("button", { name: door }).click();
    await expect(tab).toHaveURL(/\/portal$/);
  };
  await page.goto("/");
  await expect(page.getByRole("main")).toContainText(/not for clinical use/i);
  await enter(page, "Enter as a patient");
  const other = await context.newPage();
  await enter(other, "Enter as a therapist");

  const sessions = await Promise.all(
    [page, other].map(async (tab) => {
      await tab.getByRole("region", { name: "Next call" }).getByRole("button", { name: /Join call/ }).click();
      await expect(tab).toHaveURL(/\/setup\?session=/);
      return new URL(tab.url()).searchParams.get("session");
    }),
  );
  expect(sessions[0]).toBe(sessions[1]);
  expect(page.url() + other.url()).not.toContain("token");
});

test("starting over gives a fresh demo, and an expired one is replaced", async ({ page }) => {
  await page.goto("/");
  const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem("signmind.demo") ?? "{}").client?.token);
  await page.getByRole("button", { name: "Enter as a patient" }).click();
  await expect(page).toHaveURL(/\/portal$/);
  const first = await kept();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Start over with a fresh demo" }).click();
  await expect(page).toHaveURL(/\/portal$/);
  const second = await kept();
  expect(second).not.toBe(first);

  await page.evaluate(() => {
    const pair = JSON.parse(localStorage.getItem("signmind.demo")!);
    pair.client.token = "expired";
    localStorage.setItem("signmind.demo", JSON.stringify(pair));
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Enter as a patient" }).click();
  await expect(page.getByRole("heading", { name: "Hello, Jordan" })).toBeVisible();
});

test("the patient sees a record only while it is published", async ({ browser, request }) => {
  const demo = await launch(request);
  const [therapist, client] = await Promise.all([person(browser, demo, "therapist"), person(browser, demo, "client")]);
  const received: string[] = [];
  client.page.on("response", async (response) => {
    if (response.url().startsWith(`${API}/api/`)) received.push(await response.text().catch(() => ""));
  });
  await client.page.goto("/portal/shared");
  // Everything ever shared, newest first.
  await client.page.getByRole("tab", { name: "History" }).click();
  const shared = client.page.getByRole("tabpanel", { name: "History" });
  await expect(shared.getByRole("heading", { name: "Example prescription" })).toBeVisible();

  const { page } = therapist;
  await page.goto(`/portal/patients/${demo.client_id}?tab=notes`);
  await expect(page.getByRole("heading", { name: "Family dinners" })).toBeVisible();
  await page.getByRole("button", { name: "Write a note" }).click();
  await page.getByLabel("Attach to a meeting").selectOption({ index: 2 });
  await page.getByLabel("Title").fill("Seats and slides");
  await page.getByLabel("Text", { exact: true }).fill("Try the seat by the window.");
  await page.getByRole("button", { name: "Keep private" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Only you can read it" })).toBeVisible();

  await client.page.reload();
  await client.page.getByRole("tab", { name: "History" }).click();
  await expect(shared.getByRole("heading", { name: "Example prescription" })).toBeVisible();
  await expect(client.page.getByText("Seats and slides")).toHaveCount(0);
  expect(received.join()).not.toContain("by the window");

  // Publishing reaches an open page by itself, in the list and on the meeting in the calendar.
  await page.getByRole("button", { name: "Share with Jordan Seats and slides" }).click();
  await expect(page.getByRole("heading", { name: "Seats and slides" })).toBeVisible();
  await expect(shared.getByRole("heading", { name: "Seats and slides" })).toBeVisible({ timeout: 15_000 });
  await client.page.getByRole("tab", { name: "By meeting" }).click();
  await client.page.getByRole("list", { name: "Meetings and dates" }).getByRole("button", { name: /Session \d/ }).last().click();
  await expect(client.page.getByRole("tabpanel", { name: "By meeting" })).toBeVisible();

  await page.getByRole("button", { name: "Stop sharing Seats and slides" }).click();
  await expect(client.page.getByText("Seats and slides")).toHaveCount(0, { timeout: 15_000 });
  await expect(client.page.getByRole("button", { name: /Share with|Edit|Delete/ })).toHaveCount(0);
  expect([...therapist.problems, ...client.problems]).toEqual([]);
});

test("a planned meeting reaches the patient, who checks in and joins", async ({ browser, request }) => {
  const demo = await launch(request);
  const [therapist, client] = await Promise.all([person(browser, demo, "therapist"), person(browser, demo, "client")]);
  await Promise.all([therapist.page.goto("/portal"), client.page.goto("/portal")]);
  await client.page.getByRole("button", { name: "Hard", exact: true }).click();
  await expect(client.page.getByText("Shared with your therapist.")).toBeVisible();
  const { meetings } = await rest<{ meetings: Meeting[] }>(request, demo, "therapist", "/meetings");
  expect(meetings.find((m) => m.session_id === demo.session_id)?.checkin).toBe(2);

  const { page } = therapist;
  await page.getByRole("button", { name: "Add to calendar" }).click();
  await page.getByRole("combobox", { name: "Patient" }).selectOption({ label: "Jordan Vale" });
  await page.getByLabel("Title").fill("Extra call");
  await page.getByRole("form", { name: "Plan a meeting" }).getByRole("button", { name: "Add to calendar" }).click();
  await client.page.getByRole("button", { name: "Join call Extra call" }).click({ timeout: 15_000 });
  await expect(client.page).toHaveURL(/\/setup\?session=/);
  const id = new URL(client.page.url()).searchParams.get("session")!;
  expect(id).not.toBe(demo.session_id);
  await page.getByRole("button", { name: "Join call Extra call" }).click();
  await expect(page).toHaveURL(new RegExp(id));
  const fresh = { ...demo, session_id: id };
  await Promise.all([join(therapist, fresh), join(client, fresh)]);
  expect([...therapist.problems, ...client.problems]).toEqual([]);
});

test("the therapist reads the story, asks about the history", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page, problems } = await person(browser, demo, "therapist");
  await page.goto("/portal/patients");
  await page.getByRole("link", { name: /^Jordan Vale/ }).click();
  await page.getByRole("radio", { name: "Pleasant and unpleasant" }).check();
  await page.getByRole("region", { name: "Story graph" }).getByRole("button", { name: /^Excluded/ }).click();
  await expect(page.getByRole("complementary", { name: "Selected line" }).locator("mark")).toContainText(/excluded/i);
  await expect(page.getByRole("region", { name: "What changed between visits" })).toBeVisible();

  await page.getByRole("tab", { name: "Visits" }).click();
  const log = page.getByRole("log", { name: "Conversation" });
  await page.getByRole("button", { name: "How did Jordan feel about family?" }).click();
  await expect(log.locator("mark").first()).toBeVisible();
  await page.getByLabel("Your question").fill("Is Jordan depressed?");
  await page.keyboard.press("Enter");
  await expect(log).toContainText("I can't assess, explain or advise.");
  await page.getByRole("list", { name: "Visits" }).getByRole("link").nth(1).click();
  await expect(page).toHaveURL(/\/review\//);
  expect(problems).toEqual([]);
});

test("a patient is turned away from the therapist's patient page", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page } = await person(browser, demo, "client");
  await page.goto(`/portal/patients/${demo.client_id}?tab=notes`);
  await expect(page.getByRole("heading", { name: "This page is for the therapist" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("Family dinners");
});

test("a note written after the call can be shared with the patient", async ({ browser, request }) => {
  const demo = await launch(request);
  const [therapist, client] = await Promise.all([person(browser, demo, "therapist"), person(browser, demo, "client")]);
  const { page } = therapist;
  await join(therapist, demo);
  await meeting.end(page);
  const notes = page.getByRole("region", { name: "Your notes" });
  await notes.getByRole("textbox").first().fill("Ask for the slides early.");
  await notes.getByRole("button", { name: "Save note" }).click();
  await notes.getByRole("button", { name: "Share with patient" }).click();
  await expect(notes.getByText("Shared with patient")).toBeVisible();
  const { meetings } = await rest<{ meetings: Meeting[] }>(request, demo, "client", "/meetings");
  const records: PatientRecord[] = meetings.find((m) => m.session_id === demo.session_id)!.records;
  expect(records.map((r) => r.body)).toContain("Ask for the slides early.");
  await client.page.goto("/portal/shared");
  await expect(client.page.getByRole("tabpanel")).toContainText("Ask for the slides early.");
});

test("a check-in is only called shared once it is saved", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page } = await person(browser, demo, "client");
  await page.goto("/portal");
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/checkin", async (route) => {
    await held;
    await route.continue();
  });
  const good = page.getByRole("button", { name: "Good", exact: true });
  await good.click();
  await expect(good).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Shared with your therapist.")).toHaveCount(0);
  answer();
  await expect(page.getByText("Shared with your therapist.")).toBeVisible();
});

test("a therapist adds a patient, and the link lets that person in once", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page } = await person(browser, demo, "therapist");
  await page.goto("/portal/patients");
  await page.getByRole("button", { name: "Add a patient" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Ravi Example");
  await page.getByRole("button", { name: "Add and get a link" }).click();
  const link = await page.getByRole("textbox", { name: "Invitation link for Ravi Example" }).inputValue();
  await expect(page.getByRole("link", { name: /^Ravi Example.*Not signed up yet/ })).toBeVisible();

  const visitor = await (await browser.newContext()).newPage();
  const requested: string[] = [];
  visitor.on("request", (sent) => requested.push(sent.url()));
  await visitor.goto(link);
  await visitor.getByRole("button", { name: "Continue as Ravi Example" }).click();
  await expect(visitor).toHaveURL(/\/portal$/);
  await expect(visitor.getByRole("heading", { name: "Hello, Ravi" })).toBeVisible();
  // The code never travels in an address, so it is in nobody's log.
  expect(requested.join()).not.toContain(link.split("#")[1]);

  await visitor.goto("/");
  await visitor.goto(link);
  await expect(visitor.getByRole("heading", { name: "This invitation doesn't work" })).toBeVisible();
});
