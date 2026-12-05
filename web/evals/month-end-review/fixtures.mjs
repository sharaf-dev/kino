import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export async function loadFixture(dataset = "raw", manifestPath) {
  const manifestUrl = manifestPath
    ? pathToFileURL(resolve(manifestPath))
    : new URL("../../examples/month-end-review/manifest.json", import.meta.url);
  const manifest = JSON.parse(await readFile(manifestUrl, "utf8"));
  if (manifest.schemaVersion !== 1 || !Object.hasOwn(manifest.datasets, dataset)) {
    throw new Error("Unknown fixture dataset or unsupported manifest version");
  }

  return {
    dataset: manifest.datasets[dataset],
    manifestVersion: manifest.schemaVersion,
    originalPath: (path) => fileURLToPath(new URL(path, manifestUrl)),
  };
}
