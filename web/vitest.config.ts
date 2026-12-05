import { cloudflareTest } from "@cloudflare/vitest-pool-workers";
import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

const resolve = { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } };

export default defineConfig({
  test: {
    projects: [
      {
        resolve,
        test: {
          name: "react",
          environment: "jsdom",
          include: ["**/*.test.tsx"],
          setupFiles: ["./test/react.setup.ts"],
        },
      },
      {
        resolve,
        test: {
          name: "server",
          include: ["**/*.test.ts"],
          exclude: [...configDefaults.exclude, "**/*.d1.test.ts"],
        },
      },
      {
        resolve,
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
