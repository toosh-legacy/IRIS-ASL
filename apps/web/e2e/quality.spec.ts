import { axe, call, heard, launch, noOverflow, person, setupPath, test } from "./helpers";

const PHONE = { width: 390, height: 844 };

for (const role of ["therapist", "client"] as const)
  test(`${role} pages pass axe and fit a phone`, async ({ browser, request }) => {
    test.setTimeout(process.env.CI ? 180_000 : 90_000);
    const demo = await launch(request);
    const { page } = await person(browser, demo, role);
    const paths = ["/", "/login", "/portal", role === "client" ? "/portal/shared" : "/portal/patients", setupPath(demo), `/review/${demo.session_id}`];
    if (role === "therapist")
      for (const tab of ["overview", "visits", "notes"])
        paths.push(`/portal/patients/${demo.client_id}?tab=${tab}`);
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

test("the call passes axe and fits a phone, with captions on screen", async ({ browser, request }) => {
  const { therapist, client } = await call(browser, request);
  for (const who of [therapist, client]) {
    const { page } = who;
    await heard(who, "relieved because");
    await axe(page);
    await page.setViewportSize(PHONE);
    await noOverflow(page);
    await axe(page);
  }
});
