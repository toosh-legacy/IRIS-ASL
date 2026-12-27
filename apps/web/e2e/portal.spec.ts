import { API, call, expect, join, launch, meeting, person, rest, test } from "./helpers";
import type { Meeting, PatientRecord } from "../lib/types";

test("two tabs, one door each, meet in the same call", async ({ page, context }) => {
  const enter = async (tab: typeof page, door: string, name: string) => {
    await tab.goto("/");
    await tab.getByRole("radio", { name: door }).check();
    await tab.getByRole("button", { name: `Enter as ${name}` }).click();
    await expect(tab).toHaveURL(/\/portal$/);
  };
  await page.goto("/");
  await expect(page.getByRole("main")).toContainText(/not for clinical use/i);
  await enter(page, "I'm a patient", "Jordan Vale");
  const other = await context.newPage();
  await enter(other, "I'm a therapist", "Dr. Mara Ellison");

  const sessions = await Promise.all(
    [page, other].map(async (tab) => {
      await tab.getByRole("region", { name: "Next call" }).getByRole("button", { name: /Join call/ }).click();
      await expect(tab).toHaveURL(/\/setup\?session=/);
      return new URL(tab.url()).searchParams.get("session");
    }),
  );
  expect(sessions[0]).toBe(sessions[1]);
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("switch", { name: "Live processing" })).not.toBeChecked();
  expect(page.url() + other.url()).not.toContain("token");
});

test("starting over gives a fresh demo, and an expired one is replaced", async ({ page }) => {
  await page.goto("/");
  const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem("signmind.demo") ?? "{}").client?.token);
  await page.getByRole("button", { name: "Enter as Jordan Vale" }).click();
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
  await page.getByRole("button", { name: "Enter as Jordan Vale" }).click();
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
  await page.goto(`/portal/patients/${demo.client_id}?tab=personal`);
  await expect(page.getByRole("heading", { name: "Family dinners" })).toBeVisible();
  await page.getByRole("button", { name: "Write a record" }).click();
  await page.getByLabel("Attach to a meeting").selectOption({ index: 2 });
  await page.getByLabel("Title").fill("Seats and slides");
  await page.getByLabel("Text", { exact: true }).fill("Try the seat by the window.");
  await page.getByRole("button", { name: "Keep personal" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Personal records" })).toBeVisible();

  await client.page.reload();
  await client.page.getByRole("tab", { name: "History" }).click();
  await expect(shared.getByRole("heading", { name: "Example prescription" })).toBeVisible();
  await expect(client.page.getByText("Seats and slides")).toHaveCount(0);
  expect(received.join()).not.toContain("by the window");

  // Publishing reaches an open page by itself, in the list and on the meeting in the calendar.
  await page.getByRole("button", { name: "Publish to patient Seats and slides" }).click();
  await page.getByRole("tab", { name: "Published records" }).click();
  await expect(page.getByRole("heading", { name: "Seats and slides" })).toBeVisible();
  await expect(shared.getByRole("heading", { name: "Seats and slides" })).toBeVisible({ timeout: 15_000 });
  await client.page.getByRole("tab", { name: "By meeting" }).click();
  await client.page.getByRole("list", { name: "Meetings and dates" }).getByRole("button", { name: /Session \d/ }).last().click();
  await expect(client.page.getByRole("tabpanel", { name: "By meeting" })).toBeVisible();

  await page.getByRole("button", { name: "Make personal Seats and slides" }).click();
  await expect(client.page.getByText("Seats and slides")).toHaveCount(0, { timeout: 15_000 });
  await expect(client.page.getByRole("button", { name: /Publish|Edit|Delete/ })).toHaveCount(0);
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
  await page.getByRole("button", { name: "Plan a meeting" }).click();
  await page.getByRole("combobox", { name: "Patient" }).selectOption({ label: "Jordan Vale" });
  await page.getByLabel("Title").fill("Extra call");
  await page.getByRole("button", { name: "Add to calendar" }).click();
  const planned = client.page.getByRole("region", { name: "Calendar" }).getByRole("listitem").filter({ hasText: "Extra call" });
  await planned.getByRole("button", { name: /Join call/ }).click({ timeout: 15_000 });
  await expect(client.page).toHaveURL(/\/setup\?session=/);
  const id = new URL(client.page.url()).searchParams.get("session")!;
  expect(id).not.toBe(demo.session_id);
  await page.getByRole("listitem").filter({ hasText: "Extra call" }).getByRole("button", { name: /Join call/ }).click();
  await expect(page).toHaveURL(new RegExp(id));
  const fresh = { ...demo, session_id: id };
  await Promise.all([join(therapist, fresh), join(client, fresh)]);
  expect([...therapist.problems, ...client.problems]).toEqual([]);
});

test("the therapist reads patterns, follows a topic and asks about the history", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page, problems } = await person(browser, demo, "therapist");
  await page.goto("/portal/patients");
  await page.getByRole("button", { name: /^Jordan Vale/ }).click();
  await page.getByRole("link", { name: "Open full history of Jordan Vale" }).click();
  await page.getByRole("button", { name: /^Excluded, said in 1 line/ }).click();
  await expect(page.getByRole("region", { name: "Check-ins and feelings by meeting" }).locator("mark")).toContainText(/excluded/i);
  await page.getByRole("tab", { name: "Connections" }).click();
  const topic = page.getByRole("list", { name: "Topics" }).getByRole("button", { name: "Family" });
  await topic.click();
  await expect(topic).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("tab", { name: "Transcripts" }).click();
  const log = page.getByRole("log", { name: "Conversation" });
  await page.getByRole("button", { name: "How did Jordan feel about family?" }).click();
  await expect(log.locator("mark").first()).toBeVisible();
  await expect(log.getByRole("link", { name: /Session \d, / }).first()).toBeVisible();
  await page.getByLabel("Your question").fill("Is Jordan depressed?");
  await page.keyboard.press("Enter");
  await expect(log).toContainText("I can't assess, explain or advise.");
  await page.getByRole("link", { name: "Read Session 2" }).click();
  await expect(page).toHaveURL(/\/review\//);
  expect(problems).toEqual([]);
});

test("a patient is turned away from the therapist's patient page", async ({ browser, request }) => {
  const demo = await launch(request);
  const { page } = await person(browser, demo, "client");
  await page.goto(`/portal/patients/${demo.client_id}?tab=personal`);
  await expect(page.getByRole("heading", { name: "This page is for the therapist" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("Family dinners");
});

test("a note written during the call can be published to the patient", async ({ browser, request }) => {
  const { demo, therapist, client } = await call(browser, request);
  await meeting.open(therapist.page, "Insights");
  const insights = meeting.insights(therapist.page);
  await insights.getByRole("button", { name: "Note", exact: true }).click();
  await insights.getByRole("textbox").first().fill("Ask for the slides early.");
  await insights.getByRole("button", { name: "Save note" }).click();
  await insights.getByRole("button", { name: "Publish to patient" }).click();
  await expect(insights.getByText("Published to patient")).toBeVisible();
  const { meetings } = await rest<{ meetings: Meeting[] }>(request, demo, "client", "/meetings");
  const records: PatientRecord[] = meetings.find((m) => m.session_id === demo.session_id)!.records;
  expect(records.map((r) => r.body)).toContain("Ask for the slides early.");
  await meeting.end(therapist.page);
  await client.page.getByRole("link", { name: "Back to your home page" }).click();
  await client.page.getByRole("link", { name: "Shared with you" }).click();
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
  await expect(page.getByRole("button", { name: /^Ravi Example.*Not signed up yet/ })).toBeVisible();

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
