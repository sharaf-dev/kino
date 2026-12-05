import { cloudflareTest } from "@cloudflare/vitest-pool-workers";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "react",
          environment: "jsdom",
          include: ["**/*.test.tsx"],
          setupFiles: ["./test/react.setup.ts"],
        },
      },
      {
        test: {
          name: "server",
          include: ["**/*.test.ts"],
          exclude: [...configDefaults.exclude, "**/*.d1.test.ts"],
        },
      },
      {
        plugins: [
          cloudflareTest({
            miniflare: {
              compatibilityDate: "2026-05-15",
              compatibilityFlags: ["nodejs_compat"],
              d1Databases: ["DB"],
            },
          }),
        ],
        test: {
          name: "d1",
          include: ["**/*.d1.test.ts"],
        },
      },
    ],
  },
});
