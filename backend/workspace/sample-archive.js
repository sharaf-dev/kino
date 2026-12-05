import { inflateRawSync } from "node:zlib";

const archivePath = "../../design-reference/november-sample-files.zip";
const sampleDocument = /^d\d+$/;
let archive;

async function readArchive() {
  if (import.meta.env?.SSR) {
    const { default: dataUrl } = await import("../../design-reference/november-sample-files.zip?url&inline");
    return Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(",") + 1)), character => character.charCodeAt(0));
  }
  const { readFile } = await import("node:fs/promises");
  return readFile(new URL(archivePath, import.meta.url));
}

async function indexArchive() {
  const bytes = await readArchive();
  const directory = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = offset => directory.getUint16(offset, true);
  const u32 = offset => directory.getUint32(offset, true);
  const entries = new Map();
  const end = bytes.length - 22;
  if (u32(end) !== 0x06054b50 || u16(end + 20)) throw new Error("Invalid bundled sample archive.");
  const count = u16(end + 10);
  let offset = u32(end + 16);
  const decoder = new TextDecoder();
  for (let index = 0; index < count; index++) {
    if (u32(offset) !== 0x02014b50) throw new Error("Invalid bundled sample entry.");
    const nameLength = u16(offset + 28);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    const crc = u32(offset + 16);
    const method = u16(offset + 10);
    const local = u32(offset + 42);
    if (u32(local) !== 0x04034b50) throw new Error("Invalid bundled sample file.");
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    if (name.endsWith(".pdf") && (method === 0 || method === 8)) {
      const payload = bytes.subarray(start, start + u32(offset + 20));
      entries.set(name, { crc, read: () => method === 8 ? inflateRawSync(payload) : payload });
    }
    offset += 46 + nameLength + u16(offset + 30) + u16(offset + 32);
  }
  return entries;
}

export async function sampleDocuments(data) {
  const sampleId = data.sampleId || (data.activity.some(item => item.event === "Loaded the November demo") ? "legacy" : "");
  if (!sampleId || !data.docs.some(doc => sampleDocument.test(doc.id))) return data.docs;
  const entries = await (archive ??= indexArchive());
  return data.docs.map(doc => sampleDocument.test(doc.id) && entries.has(doc.file)
    ? { ...doc, fileId: `sample-${sampleId}-${doc.id}` }
    : doc);
}

export async function sampleOriginal(archiveName) {
  const entries = await (archive ??= indexArchive());
  return entries.get(archiveName);
}
