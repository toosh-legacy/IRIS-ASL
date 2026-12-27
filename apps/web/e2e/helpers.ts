import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";
import type { Role, ServerEvent, Transcript, User } from "../lib/types";

export { expect };
/** Closes every page a test opened. Left alone, old calls keep running and starve the tests after them. */
export const test = base.extend<{ tidy: void }>({
  tidy: [
    async ({ browser }, use) => {
      await use();
      await Promise.all(browser.contexts().map((context) => context.close()));
    },
    { auto: true },
  ],
});

interface Seat {
  token: string;
  user: User;
}
export interface DemoLaunch {
  session_id: string;
  client_id: string;
  therapist: Seat;
  client: Seat;
}

export const API = process.env.E2E_API_URL ?? "http://127.0.0.1:8000";

/** Each test launches its own sandbox organisation, so tests share nothing and can run together. */
export async function launch(request: APIRequestContext): Promise<DemoLaunch> {
  const response = await request.post(`${API}/api/demo/launch`, { data: {} });
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()) as DemoLaunch;
}

export interface Person {
  role: Role;
  page: Page;
  context: BrowserContext;
  /** Every WebSocket frame this browser received, parsed. */
  frames: ServerEvent[];
  /** Uncaught exceptions and console errors. */
  problems: string[];
}

export async function person(
  browser: Browser,
  demo: DemoLaunch,
  role: Role,
  options: { denyMedia?: boolean; viewport?: { width: number; height: number } } = {},
): Promise<Person> {
  const context = await browser.newContext({ viewport: options.viewport ?? { width: 1360, height: 850 } });
  // Sign in the way the app does: identity lives in this tab's sessionStorage, never in a URL.
  await context.addInitScript(
    ([key, value]) => {
      if (window === window.top && !sessionStorage.getItem(key)) sessionStorage.setItem(key, value);
    },
    ["signmind.identity", JSON.stringify(demo[role])] as const,
  );
  if (options.denyMedia)
    await context.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () =>
        Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
    });
  const page = await context.newPage();
  const someone: Person = { role, page, context, frames: [], problems: [] };
  page.on("websocket", (socket) =>
    socket.on("framereceived", ({ payload }) => someone.frames.push(JSON.parse(String(payload)) as ServerEvent)),
  );
  page.on("pageerror", (error) => someone.problems.push(`uncaught: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") someone.problems.push(message.text());
  });
  return someone;
}

export const setupPath = (demo: DemoLaunch) => `/setup?session=${demo.session_id}`;

export const setup = {
  consent: (page: Page, name: "Live processing" | "Save confirmed captions" | "Use in memory search") =>
    page.getByRole("switch", { name }),
  open: (page: Page) => page.getByRole("button", { name: "Settings" }).click(),
  done: (page: Page) => page.getByRole("button", { name: "Done" }).click(),
  join: (page: Page) => page.getByRole("button", { name: "Join session" }),
};

export const meeting = {
  /** Opens a panel, closing whichever was open. */
  open: async (page: Page, name: "Transcript" | "Insights" | "Settings") => {
    const button = page.getByRole("group", { name: "Panels" }).getByRole("button", { name });
    if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true");
  },
  captions: (page: Page) => page.getByRole("region", { name: "Live captions" }),
  start: (page: Page) => page.getByRole("button", { name: "Start captions" }),
  stop: (page: Page) => page.getByRole("button", { name: "Stop processing" }),
  leave: (page: Page) => page.getByRole("button", { name: "Leave", exact: true }),
  /** The therapist is asked whether to end the session for both people or just step out. */
  end: async (page: Page) => {
    await page.getByRole("button", { name: "Leave", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "End session" }).click();
    // Leaving this page earlier could cancel the request that ends it.
    await expect(page).toHaveURL(/\/review\//);
  },
  remoteVideo: (page: Page) => page.getByLabel("Remote video"),
  line: (page: Page, text: string | RegExp) => page.locator("[data-utterance-id]").filter({ hasText: text }),
  settled: (page: Page, text: string | RegExp) =>
    page.locator('[data-utterance-id][data-state="settled"], [data-utterance-id][data-state="corrected"]').filter({ hasText: text }),
  insights: (page: Page) => page.getByRole("complementary", { name: "Private insights" }),
};

export async function join(who: Person, demo: DemoLaunch, scopes: "all" | "live" = "all") {
  const { page, role } = who;
  await page.goto(setupPath(demo));
  await expect(page.getByText("Fixture mode: captions are simulated.")).toBeVisible();
  await setup.open(page);
  await setup.consent(page, "Live processing").click();
  if (scopes === "all") {
    await setup.consent(page, "Save confirmed captions").click();
    if (role === "client") await setup.consent(page, "Use in memory search").click();
  }
  await setup.done(page);
  await setup.join(page).click();
  await expect(page).toHaveURL(new RegExp(`/session/${demo.session_id}`));
  await meeting.open(page, "Transcript");
}

/** Both people set up, consented and in the call, with the transcript open. */
export async function call(browser: Browser, request: APIRequestContext) {
  const demo = await launch(request);
  const [therapist, client] = await Promise.all([
    person(browser, demo, "therapist"),
    person(browser, demo, "client"),
  ]);
  await Promise.all([join(therapist, demo), join(client, demo)]);
  return { demo, therapist, client };
}

export async function axe(page: Page) {
  // Colours are only meaningful once a fade has finished. Two frames let a resize start its own.
  await page.evaluate(async () => {
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
    const ending = document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime));
    await Promise.allSettled(ending.map((a) => a.finished));
  });
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target.join(" ")} ${n.failureSummary}`).join(" | ")}`),
  ).toEqual([]);
}

export async function noOverflow(page: Page) {
  const size = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll("body *")]
      .filter((e) => e.getBoundingClientRect().right > width + 1)
      .slice(0, 5)
      .map((e) => `${e.tagName}.${e.className}`);
    return { scroll: document.documentElement.scrollWidth, width, wide };
  });
  expect(size.scroll, size.wide.join("\n")).toBeLessThanOrEqual(size.width);
}

export const transcripts = (who: Person): Transcript[] =>
  who.frames.flatMap((f) => (f.type === "transcript.updated" ? [f.transcript] : []));

export async function rest<T>(request: APIRequestContext, demo: DemoLaunch, role: Role, path: string): Promise<T> {
  const response = await request.get(`${API}/api${path}`, {
    headers: { Authorization: `Bearer ${demo[role].token}` },
  });
  expect(response.ok(), `${path} ${response.status()}`).toBe(true);
  return (await response.json()) as T;
}
