import vinext from "vinext";
import { defineConfig } from "vite";
import hosting from "./.openai/hosting.json";
import { readExecutionProfile } from "./scripts/execution-profile.mjs";
import { configureToolEnvironment } from "./scripts/tool-environment.mjs";
import { sites } from "./scripts/vite/sites-vite-plugin";

export default defineConfig(async () => {
  configureToolEnvironment(process.cwd());
  const { cloudflare } = await import("@cloudflare/vite-plugin");
  const managedLinux = readExecutionProfile() === "managed-linux";
  return {
    server: {
      ...(managedLinux
        ? { host: "0.0.0.0", allowedHosts: ["terminal.local"] }
        : { host: "127.0.0.1" }),
      fs: {
        deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", ".dev.vars*", "**/.wrangler/**", "**/.sites-runtime/**"],
      },
    },
    plugins: [
      vinext(),
      sites({ mockAuth: !managedLinux }),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        inspectorPort: false,
        config: {
          main: "./worker/index.ts",
          compatibility_flags: ["nodejs_compat"],
          d1_databases: [{
            binding: hosting.d1,
            database_name: "site-creator-d1",
            database_id: "00000000-0000-4000-8000-000000000000",
            migrations_dir: "../../drizzle",
          }],
          r2_buckets: [{ binding: hosting.r2, bucket_name: "site-creator-r2" }],
        },
      }),
    ],
  };
});
