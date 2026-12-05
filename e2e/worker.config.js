import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testMatch: "worker-check.js",
  workers: 1,
  timeout: 45_000,
  outputDir: "../.wrangler/worker-browser-test-results",
  use: { ...devices["Desktop Chrome"], trace: "retain-on-failure" },
});
