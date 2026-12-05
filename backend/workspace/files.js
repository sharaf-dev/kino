import { check, parseStatement, types } from "../../design-reference/data.js";
import { sampleDocuments, sampleOriginal } from "./sample-archive.js";
import {
  activeWorkspace, activity, changes, currentArgs, currentSnapshot, currentSql, database, digest, fingerprint,
  invalidateEvidence, prepare, recordScope, requireInput, resetStatement, scopedWorkspace, scopeSql,
  sampleCompany, samplePeriod, stale, updateWorkspace, uuid, validId, validPeriod, validText, WorkspaceError,
} from "./store.js";

const proofLimit = 60;
const statementLimit = 1024 * 1024;
const proofSizeLimit = 10 * 1024 * 1024;
const proofTypes = new Map([
  ["pdf", ["application/pdf", [0x25, 0x50, 0x44, 0x46, 0x2d]]],
  ["jpg", ["image/jpeg", [0xff, 0xd8, 0xff]]],
  ["jpeg", ["image/jpeg", [0xff, 0xd8, 0xff]]],
  ["png", ["image/png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]]],
]);

function requireBucket(env) {
  if (!env.BUCKET) throw new WorkspaceError(503, "Original file storage is unavailable.");
  return env.BUCKET;
}

function proofMetadata(raw) {
  if (raw === null) return { type: "Other", number: "", date: "", party: "", amount: 0, signed: false, confidence: "Needs attention" };
  requireInput(validText(raw), "Supply valid proof metadata.");
  let metadata;
  try { metadata = JSON.parse(raw); } catch { requireInput(false, "Supply valid proof metadata."); }
  requireInput(metadata && typeof metadata === "object" && !Array.isArray(metadata), "Supply valid proof metadata.");
  const { type, number, date, party, amount, signed } = metadata;
  requireInput(types.includes(type) && validText(number, 160) && validText(party, 200) &&
    typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date &&
    typeof amount === "number" && amount >= 0 && amount <= 1_000_000_000 &&
    amount === Math.round(amount * 100) / 100 && typeof signed === "boolean",
  "Check the proof type, number, date, party, amount and signature.");
  return {
    type,
    number: number.trim(),
    date,
    party: party.trim(),
    amount,
    signed,
    confidence: number.trim() && party.trim() && type !== "Other" && (amount > 0 || type === "Delivery order") ? "High" : "Needs attention",
    ...(type === "Quotation" ? { aside: "A quotation shows a proposed purchase." } : {}),
  };
}

async function parseUpload(form, period) {
  const file = form.get("file");
  const kind = form.get("kind");
  requireInput(kind === "statement" || kind === "proof", "Choose a CIMB statement or a supporting document.");
  requireInput(file && typeof file.arrayBuffer === "function" && validText(file.name, 200) && file.name.trim() &&
    !/[\x00-\x1f\x7f/\\]/.test(file.name), "Choose a file with a valid name.");
  requireInput(file.size > 0 && file.size <= (kind === "statement" ? statementLimit : proofSizeLimit),
    kind === "statement" ? "Upload a CIMB CSV under 1 MiB." : "Upload a non-empty PDF, JPEG or PNG under 10 MiB.");
  const extension = file.name.split(".").at(-1).toLowerCase();
  const bytes = await file.arrayBuffer();
  if (kind === "statement") {
    requireInput(extension === "csv", "Upload the CIMB statement as a CSV.");
    let statement;
    try { statement = parseStatement(new TextDecoder("utf-8", { fatal: true }).decode(bytes), period); }
    catch (error) { throw new WorkspaceError(400, error instanceof TypeError ? "Upload a readable UTF-8 CIMB CSV." : error.message); }
    requireInput(statement.rows.length <= 500 && statement.rows.every(row => row.party.length <= 200 && row.ref.length <= 200),
      "Use a statement with at most 500 rows and descriptions and references up to 200 characters.");
    return { kind, name: file.name, contentType: "text/csv; charset=utf-8", bytes, statement };
  }

  const proof = proofTypes.get(extension);
  const view = new Uint8Array(bytes);
  requireInput(proof && proof[1].every((byte, index) => view[index] === byte),
    "Upload supporting evidence as a valid PDF, JPEG or PNG.");
  return { kind, name: file.name, contentType: proof[0], bytes, metadata: proofMetadata(form.get("metadata")) };
}

const lookupReceipt = (db, record, requestId) => prepare(db,
  `SELECT id, fingerprint FROM files WHERE ${scopeSql} AND request_id = ?`, [...recordScope(record), requestId]).first();

function verifyReceipt(receipt, hash) {
  if (receipt.fingerprint !== hash) stale("This upload request was already used for a different file.");
}

async function updateEvidence(record, upload, form, id) {
  const { data } = record;
  if (data.signed) stale("This month is signed off and its records are locked.");
  if (upload.kind === "statement") {
    if (data.approved) stale("This client request has been approved and its records are locked.");
    if (data.rows.length && form.get("confirmed") !== "true") stale("Confirm replacing the current statement.");
    resetStatement(data);
    Object.assign(data, upload.statement, { statementFileId: id, source: upload.name });
    activity(data, "Statement imported", `Reconciled ${upload.statement.rows.length} bank rows from ${upload.name}.`);
    return;
  }

  const replaceId = form.get("replaceId");
  const before = check(data);
  if (replaceId !== null) {
    requireInput(validId(replaceId), "Choose a valid supporting document to replace.");
    if (!(await sampleDocuments(data)).some(doc => doc.id === replaceId && doc.fileId)) {
      throw new WorkspaceError(404, "This supporting document is unavailable.");
    }
    data.docs = data.docs.filter(doc => doc.id !== replaceId);
  } else if (data.docs.length >= proofLimit) {
    requireInput(false, "This month already has 60 supporting documents. Replace an existing file to continue.");
  }

  data.docs.push({ id: `upload-${id}`, fileId: id, file: upload.name, ...upload.metadata });
  const evidence = row => JSON.stringify([row.status, row.flags, row.documents.map(doc => doc.id)]);
  const previous = new Map(before.map(row => [row.id, evidence(row)]));
  const changed = new Set(check(data).filter(row => row.needs && evidence(row) !== previous.get(row.id)).map(row => row.id));
  for (const row of data.rows) {
    if (!changed.has(row.id)) continue;
    delete row.decision;
    delete row.note;
  }
  invalidateEvidence(data);
  activity(data, replaceId ? "Supporting document replaced" : "Supporting document imported", upload.name);
}

async function discard(bucket, key) {
  try { await bucket.delete(key); } catch { /* A failed cleanup cannot expose an unpublished original. */ }
}

export async function importFile(env, userId, form) {
  const db = database(env, userId);
  requireInput(form && typeof form.get === "function");
  const command = Object.fromEntries(["companyId", "period", "revision", "selection"].map(key => [key, form.get(key)]));
  const record = await scopedWorkspace(db, userId, command, { checkRevision: false });
  const requestId = form.get("requestId");
  requireInput(validId(requestId), "Supply a valid upload request id.");
  const upload = await parseUpload(form, record.period);
  const hash = await fingerprint([upload.kind, upload.name, upload.metadata, form.get("replaceId"), await digest(upload.bytes)]);
  const previous = await lookupReceipt(db, record, requestId);
  if (previous) {
    verifyReceipt(previous, hash);
    await scopedWorkspace(db, userId, command, { checkRevision: false });
    return currentSnapshot(db, userId);
  }
  if (record.revision !== command.revision) stale();
  const id = uuid();
  await updateEvidence(record, upload, form, id);
  const key = `originals/${id}`;
  const bucket = requireBucket(env);
  try {
    await bucket.put(key, upload.bytes, { httpMetadata: { contentType: upload.contentType } });
  } catch {
    await discard(bucket, key);
    throw new WorkspaceError(503, "The original could not be stored. Try the same upload again.");
  }

  try {
    const [file, workspace] = await db.batch([
      prepare(db, `INSERT INTO files (user_id, company_id, period, id, request_id, fingerprint, object_key, name, content_type)
        SELECT user_id, company_id, period, ?, ?, ?, ?, ?, ? FROM workspaces WHERE ${currentSql}`,
      [id, requestId, hash, key, upload.name, upload.contentType, ...currentArgs(record)]),
      ...updateWorkspace(db, record, uuid()),
    ]);
    if (changes(file) && changes(workspace)) return currentSnapshot(db, userId);
  } catch {
    let receipt;
    try { receipt = await lookupReceipt(db, record, requestId); } catch {
      throw new WorkspaceError(503, "The upload could not be confirmed. Try the same upload again.");
    }
    if (receipt?.id !== id) await discard(bucket, key);
    if (!receipt) throw new WorkspaceError(503, "The upload could not be confirmed. Try the same upload again.");
    verifyReceipt(receipt, hash);
    await scopedWorkspace(db, userId, command, { checkRevision: false });
    return currentSnapshot(db, userId);
  }
  await discard(bucket, key);
  const receipt = await lookupReceipt(db, record, requestId);
  if (!receipt) stale();
  verifyReceipt(receipt, hash);
  await scopedWorkspace(db, userId, command, { checkRevision: false });
  return currentSnapshot(db, userId);
}

export async function readFile(env, userId, id, params) {
  const db = database(env, userId);
  const companyId = params.get("companyId");
  const period = params.get("period");
  requireInput(validId(id) && validId(companyId) && validPeriod(period), "Choose a valid original file.");
  if (id.startsWith("sample-")) return readSampleFile(env, db, userId, id, companyId, period);
  const file = await prepare(db, `SELECT name, object_key, content_type FROM files WHERE ${scopeSql} AND id = ?`,
    [userId, companyId, period, id]).first();
  if (!file) throw new WorkspaceError(404, "This original file is unavailable.");
  const object = await requireBucket(env).get(file.object_key);
  if (!object) throw new WorkspaceError(404, "This original file is unavailable.");
  const disposition = file.content_type.startsWith("text/csv") ? "attachment" : "inline";
  return originalResponse(object.body, file.name, file.content_type, disposition);
}

async function readSampleFile(env, db, userId, id, companyId, period) {
  const unavailable = () => new WorkspaceError(404, "This original file is unavailable.");
  if (companyId !== sampleCompany || period !== samplePeriod) throw unavailable();
  const record = await activeWorkspace(db, userId);
  if (record.company_id !== companyId || record.period !== period) throw unavailable();
  const doc = (await sampleDocuments(record.data)).find(doc => doc.fileId === id);
  if (!doc) throw unavailable();
  const entry = await sampleOriginal(doc.file);
  const bucket = requireBucket(env);
  const contentType = "application/pdf";
  const key = `sample-originals/${await fingerprint([...recordScope(record), doc.file, entry.crc])}`;
  const object = await bucket.get(key);
  const body = object?.body ?? entry.read();
  if (!object) await bucket.put(key, body, { httpMetadata: { contentType } });
  const current = await activeWorkspace(db, userId);
  if (current.token !== record.token || !(await sampleDocuments(current.data)).some(doc => doc.fileId === id)) throw unavailable();
  return originalResponse(body, doc.file, contentType, "inline");
}

function originalResponse(body, filename, contentType, disposition) {
  const name = encodeURIComponent(filename).replace(/['()*]/g, character => "%" + character.charCodeAt(0).toString(16).toUpperCase());
  return new Response(body, { headers: {
    "Content-Type": contentType,
    "Content-Disposition": `${disposition}; filename*=UTF-8''${name}`,
    "Cache-Control": "private, no-store",
    "Content-Security-Policy": "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  } });
}
