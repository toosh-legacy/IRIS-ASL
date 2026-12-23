import { defineConfig, type LaunchOptions } from "@playwright/test";

type Engine = "chromium" | "firefox" | "webkit";
/**
 * Chromium unless asked: `E2E_BROWSER=firefox`, after `npx playwright install firefox`. WebKit on
 * Windows has no camera or WebRTC, so there only specs without video can pass.
 */
const engine = (process.env.E2E_BROWSER ?? "chromium") as Engine;

/** Fake microphones beep every second, so every engine that has one is silenced here. Keep it that way. */
const launchOptions: Record<Engine, LaunchOptions> = {
  chromium: {
    args: [
      "--mute-audio",
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      // Two contexts in one headless browser cannot resolve each other's mDNS host candidates.
      "--disable-features=WebRtcHideLocalIpsWithMdns",
    ],
  },
  firefox: {
    firefoxUserPrefs: {
      "media.volume_scale": "0.0",
      "media.navigator.streams.fake": true,
      "media.navigator.permission.disabled": true,
      "media.peerconnection.ice.obfuscate_host_addresses": false,
      "media.peerconnection.ice.loopback": true,
    },
  },
  webkit: {},
};

/** Run through `python scripts/sm.py test e2e`, which starts an isolated stack and sets these. */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  workers: 4,
  // A shared CI machine can take half a minute to paint its first pages.
  timeout: process.env.CI ? 120_000 : 45_000,
  expect: { timeout: process.env.CI ? 40_000 : 10_000 },
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    viewport: { width: 1360, height: 850 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    browserName: engine,
    launchOptions: launchOptions[engine],
  },
});
