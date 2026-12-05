import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import "./sites-env.mjs";

const config = "dist/server/wrangler.json";
const migrations = "../../drizzle";
const state = process.env.KINO_WEB_LOCAL_STATE || ".wrangler/state";
const wrangler = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
const [command, ...args] = process.argv.slice(2);

function runNode(script, args, capture = false) {
  const child = spawnSync(process.execPath, [script, ...args], {
    encoding: "utf8", stdio: ["ignore", capture ? "pipe" : "inherit", "inherit"],
  });
  if (child.error) throw child.error;
  if (child.status !== 0) process.exit(child.status ?? 1);
  return child.stdout;
}

function buildReady() {
  if (!existsSync(config)) return false;
  const binding = JSON.parse(readFileSync(config, "utf8")).d1_databases?.find(database => database.binding === "DB");
  return binding?.migrations_dir === migrations;
}

const local = ["--local", "--config", config, "--persist-to", state];
function query(sql) {
  return JSON.parse(runNode(wrangler, ["d1", "execute", "DB", ...local, "--json", "--command", sql], true));
}

function normalizedSql(text) {
  return text.trim().replace(/;$/, "").replace(/\s+/g, " ");
}

function migrationObjects(file) {
  const statements = readFileSync(path.join("drizzle", file), "utf8").split("--> statement-breakpoint")
    .map(normalizedSql).filter(Boolean);
  return statements.map(sql => {
    const created = /^CREATE (?:UNIQUE )?(TABLE|INDEX|TRIGGER) [`"]([a-z][a-z0-9_]*)[`"]/i.exec(sql);
    return created ? { name: created[2], sql } : null;
  });
}

function recordManualMigrations() {
  const [, schema, history] = query(`
    CREATE TABLE IF NOT EXISTS d1_migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE,
      applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
    );
    SELECT name, sql FROM sqlite_schema WHERE sql IS NOT NULL;
    SELECT name FROM d1_migrations;
  `);
  const recorded = new Set(history.results.map(row => row.name));
  const current = new Map(schema.results.map(row => [row.name, normalizedSql(row.sql)]));
  const adopted = [];
  for (const file of readdirSync("drizzle").filter(name => /^\d+_[a-z0-9_]+\.sql$/i.test(name)).sort()) {
    if (recorded.has(file)) continue;
    const expected = migrationObjects(file);
    if (!expected.length || expected.some(object => object === null)) break;
    if (!expected.some(({ name }) => current.has(name))) break;
    if (!expected.every(({ name, sql }) => current.get(name) === sql)) {
      throw new Error(`Local web D1 has an incomplete or different schema for ${file}. Check this web database before migrating.`);
    }
    adopted.push(file);
  }
  if (adopted.length) {
    query("INSERT OR IGNORE INTO d1_migrations (name) VALUES " + adopted.map(file => "('" + file + "')").join(","));
    console.log("Registered already applied web migrations: " + adopted.join(", "));
  }
}

if (!["dev", "preview", "migrate"].includes(command)) throw new Error("Choose dev, preview, or migrate.");
if (!buildReady()) runNode("scripts/run-framework.mjs", ["build"]);
if (!buildReady()) throw new Error("The web build did not produce a local D1 migration configuration.");
recordManualMigrations();
runNode(wrangler, ["d1", "migrations", "apply", "DB", ...local]);

if (command === "dev") {
  process.argv = [process.execPath, "scripts/run-framework.mjs", "dev", ...args, "--host", "127.0.0.1"];
  await import("./run-framework.mjs");
} else if (command === "preview") {
  // Wrangler loads .dev.vars literally beside its config. --env-file would expand the password hash.
  const built = JSON.parse(readFileSync(config, "utf8"));
  const resolveBuilt = value => path.resolve(path.dirname(config), value);
  const previewConfig = path.resolve(".env.kino-preview-" + process.pid + ".json");
  writeFileSync(previewConfig, JSON.stringify({
    ...built,
    main: resolveBuilt(built.main),
    assets: { ...built.assets, directory: resolveBuilt(built.assets.directory) },
    d1_databases: built.d1_databases.map(database => database.migrations_dir
      ? { ...database, migrations_dir: resolveBuilt(database.migrations_dir) } : database),
  }), { flag: "wx" });
  process.once("exit", () => rmSync(previewConfig, { force: true }));
  const child = spawn(process.execPath, [
    wrangler, "dev", ...args, "--local", "--config", previewConfig, "--persist-to", state,
    "--ip", "127.0.0.1", "--inspector-port", "0",
  ], { stdio: "inherit" });
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => child.kill(signal));
  child.on("error", error => { throw error; });
  child.on("exit", code => { process.exitCode = code ?? 1; });
}
