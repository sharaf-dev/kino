import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import "./sites-env.mjs";

const config = "dist/server/wrangler.json";
if (!existsSync(config)) {
  const build = spawnSync(process.execPath, ["scripts/run-framework.mjs", "build"], { stdio: "inherit" });
  if (build.error) throw build.error;
  if (build.status !== 0) process.exit(build.status ?? 1);
}
const wrangler = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
const migration = spawnSync(process.execPath, [
  wrangler, "d1", "migrations", "apply", "DB", "--local",
  "--config", config, "--persist-to", ".wrangler/state",
], { stdio: "inherit" });
if (migration.error) throw migration.error;
if (migration.status !== 0) process.exit(migration.status ?? 1);
