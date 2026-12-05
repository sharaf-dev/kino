import "./migrate-local.mjs";

process.argv.splice(2, 0, "dev");
await import("./run-framework.mjs");
