import { axe, call, expect, launch, meeting, noOverflow, person, setupPath, test } from "./helpers";

const PHONE = { width: 390, height: 844 };

for (const role of ["therapist", "client"] as const)
  test(`${role} pages pass axe and fit a phone`, async ({ browser, request }) => {
    test.setTimeout(process.env.CI ? 180_000 : 90_000);
    const demo = await launch(request);
    const { page } = await person(browser, demo, role);
    const paths = ["/", "/login", "/about", "/portal", role === "client" ? "/portal/shared" : "/portal/patients", setupPath(demo), "/history", `/review/${demo.session_id}`];
    if (role === "therapist")
      for (const tab of ["overview", "calendar", "published", "personal", "transcripts"])
        paths.push(`/portal/patients/${demo.client_id}?tab=${tab}`);
    if (role === "therapist") paths.push(`/graph/${demo.client_id}`);
    for (const path of paths)
      await test.step(path, async () => {
        await page.setViewportSize({ width: 1360, height: 850 });
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        await axe(page);
        await page.setViewportSize(PHONE);
        await noOverflow(page);
        await axe(page);
        // Text at twice the size, as someone with low vision sets it.
        await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
        await noOverflow(page);
      });
  });

test("the meeting passes axe and fits a phone, with captions on screen", async ({ browser, request }) => {
  const { therapist, client } = await call(browser, request);
  await meeting.start(client.page).click();
  for (const { page } of [therapist, client]) {
    await meeting.settled(page, "relieved because").waitFor();
    await axe(page);
    await page.setViewportSize(PHONE);
    await noOverflow(page);
    await axe(page);
  }
  // Correcting a line must be possible on a phone without hunting for the field or the button.
  const { page } = client;
  await meeting.settled(page, "relieved because").getByRole("button", { name: "Correct" }).click();
  await expect(page.getByRole("textbox", { name: "Corrected text" })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Save correction" })).toBeInViewport({ ratio: 1 });
});
