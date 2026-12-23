import { defineConfig } from "@playwright/test";

/** Run through `python scripts/sm.py test e2e`, which starts an isolated stack and sets these. */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  workers: 4,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    viewport: { width: 1360, height: 850 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: {
      args: [
        // The fake microphone beeps every second. Firefox needs the pref media.volume_scale "0.0" instead.
        "--mute-audio",
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
        // Two contexts in one headless browser cannot resolve each other's mDNS host candidates.
        "--disable-features=WebRtcHideLocalIpsWithMdns",
      ],
    },
  },
});
