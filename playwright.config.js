import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.KINO_BROWSER_URL || "http://127.0.0.1:5173";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  timeout: 60_000,
  outputDir: ".wrangler/browser-test-results",
  use: { ...devices["Desktop Chrome"], baseURL, trace: "retain-on-failure" },
  webServer: process.env.KINO_BROWSER_URL ? undefined : {
    command: "npm start",
    url: baseURL,
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
  },
});
