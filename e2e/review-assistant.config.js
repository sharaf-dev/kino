import { defineConfig, devices } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { configureToolEnvironment } from "../web/scripts/tool-environment.mjs";

configureToolEnvironment(fileURLToPath(new URL("../web/", import.meta.url)));

export default defineConfig({
  testMatch: "review-assistant-check.js",
  workers: 1,
  timeout: process.env.KINO_LIVE_REVIEW_ASSISTANT === "1" ? 660_000 : 75_000,
  outputDir: "../.wrangler/review-assistant-browser-results",
  use: { ...devices["Desktop Chrome"], trace: "off" },
});
