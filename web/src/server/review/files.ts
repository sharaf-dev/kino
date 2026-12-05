import type {
  BatchItem, BatchReceipt, BatchRequest, FileKind, ProofReceipt, ReviewError,
  ReviewOperation, ReviewResult, StagedOperationReceipt, StoredReviewScope, UploadRequest,
} from "../../review/contract";
import {
  operationFingerprint, publishReviewMutation, readReviewMonth, reviewFailure, type ReviewCondition,
} from "./guard";
import { prepareReviewJob } from "./jobs";

const proofLimit = 60;
// Base64 proof processing copies the original, its binary string, and the encoded request.
// Leave roughly a quarter of the Worker's 128 MiB isolate budget for the app and provider response.
export const maxOriginalMiB = 16;
const maxFileBytes = maxOriginalMiB * 1024 * 1024;
export const maxMultipartBytes = maxFileBytes + 64 * 1024;
const clock = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
const newExpiry = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+1 hour')";
const scopeFilter = "owner_id = ?1 AND company_id = ?2 AND period = ?3";
const scopeArgs = (scope: StoredReviewScope) => [scope.ownerId, scope.companyId, scope.period] as const;
const objectKey = (id: string) => `review-originals/${id}`;

const missing = { code: "NOT_FOUND", message: "The requested file or upload was not found." } as const;
const stale = { code: "STALE_REVISION", message: "The upload target changed. Refresh and start a new upload." } as const;
const mismatch = { code: "IDEMPOTENCY_CONFLICT", message: "The upload key or batch item is already in use." } as const;
const expired = { code: "STALE_REVISION", message: "This upload reservation expired. Start a new upload." } as const;
const retry = { code: "SERVICE_UNAVAILABLE", message: "The original could not be stored. Try this file again.", retry: true } as const;
const unsupported = { code: "UNSUPPORTED_MEDIA_TYPE", message: "Use a CSV or PDF statement, or PDF, JPEG or PNG supporting proof." } as const;

export class ReviewBodyTooLarge extends Error {}

/** Limit bytes before the multipart or JSON decoder buffers them, even without Content-Length. */
export function boundedReviewBody(request: Request, maxBytes: number) {
  const declaredLength = Number(request.headers.get("content-length"));
  if (declaredLength > maxBytes) throw new ReviewBodyTooLarge();
  let received = 0;
  const body = request.body?.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      received += chunk.byteLength;
      if (received > maxBytes) throw new ReviewBodyTooLarge();
      controller.enqueue(chunk);
    },
  }));
  return new Response(body, { headers: { "Content-Type": request.headers.get("content-type") ?? "" } });
}

function fail(error: ReviewError): ReviewResult<never> {
  return { ok: false, error };
}

function isKey(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9._~-]{1,160}$/.test(value);
}

function isKind(value: unknown): value is FileKind {
  return value === "proof" || value === "statement";
}

function filenameOf(value: string) {
  const base = value.split(/[/\\]/).at(-1) ?? "";
  return Array.from(base.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").trim()).slice(0, 255).join("");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function readBatchRequest(value: unknown): BatchRequest | null {
  if (!isRecord(value) || !isKey(value.batchId) || !Array.isArray(value.items)
    || value.items.length < 1 || value.items.length > proofLimit + 1) return null;
  const items: BatchItem[] = [];
  const ids = new Set<string>();
  const targets = new Set<string>();
  let statements = 0;
  for (const item of value.items) {
    if (!isRecord(item) || !isKey(item.itemId) || !isKind(item.kind) || typeof item.filename !== "string"
      || ids.has(item.itemId)) return null;
    const filename = filenameOf(item.filename);
    if (!filename || (item.kind === "statement" && ++statements > 1)) return null;
    ids.add(item.itemId);
    if (item.replaceSlotId !== undefined) {
      if (!isKey(item.replaceSlotId) || targets.has(item.replaceSlotId)) return null;
      targets.add(item.replaceSlotId);
      items.push({ itemId: item.itemId, kind: item.kind, filename, replaceSlotId: item.replaceSlotId });
    } else {
      items.push({ itemId: item.itemId, kind: item.kind, filename });
    }
  }
  return { batchId: value.batchId, items };
}

export function readUploadRequest(form: FormData): UploadRequest | null {
  const kind = form.get("kind");
  const batchId = form.get("batchId");
  const itemId = form.get("itemId");
  const file = form.get("file");
  const replaceSlotId = form.get("replaceSlotId");
  const expectedFileVersionId = form.get("expectedFileVersionId");
  if (!isKind(kind) || !isKey(batchId) || !isKey(itemId) || !(file instanceof File) || !filenameOf(file.name)) return null;
  const common = { kind, batchId, itemId, file };
  if (replaceSlotId === null && expectedFileVersionId === null) return common;
  if (!isKey(replaceSlotId) || !isKey(expectedFileVersionId)) return null;
  return { ...common, replaceSlotId, expectedFileVersionId };
}

export async function reserveReviewBatch(
  db: D1Database, scope: StoredReviewScope, request: BatchRequest, idempotencyKey?: string,
): Promise<ReviewResult<BatchReceipt>> {
  const items = request.items.map((item) => ({
    ...item, slotId: item.replaceSlotId ?? crypto.randomUUID(), operationId: crypto.randomUUID(),
  }));
  const payload = JSON.stringify(items);
  const selected = scopeArgs(scope);
  const count = items.filter((item) => item.kind === "proof" && !item.replaceSlotId).length;
  const batchKey = `batch:${request.batchId}`;
  const idempotency = idempotencyKey ?? batchKey;
  if (idempotencyKey !== undefined && !isKey(idempotencyKey)) return fail(mismatch);
  return publishReviewMutation(db, scope, {
    conditions: [
      {
        sql: `NOT EXISTS (
          SELECT 1 FROM json_each(?4) AS i
          LEFT JOIN review_file_versions AS f ON
            f.owner_id = ?1 AND f.company_id = ?2 AND f.period = ?3
            AND f.slot_id = json_extract(i.value, '$.replaceSlotId') AND f.current = 1
          WHERE json_extract(i.value, '$.replaceSlotId') IS NOT NULL AND
            (f.file_version_id IS NULL OR f.kind <> json_extract(i.value, '$.kind'))
        )`,
        params: [...selected, payload],
        error: stale,
      },
      {
        sql: `NOT EXISTS (
          SELECT 1 FROM review_upload_operations WHERE ${scopeFilter} AND
          (batch_id = ?4 OR (state IN ('reserved', 'staged') AND expires_at > ${clock}
            AND target_slot_id IN (SELECT json_extract(value, '$.replaceSlotId') FROM json_each(?5))))
        )`,
        params: [...selected, request.batchId, payload],
        error: mismatch,
      },
      {
        sql: `(
          SELECT count(*) FROM review_file_versions WHERE ${scopeFilter} AND kind = 'proof' AND current = 1
        ) + (
          SELECT count(*) FROM review_upload_operations WHERE ${scopeFilter} AND kind = 'proof'
            AND expected_predecessor_id IS NULL AND state IN ('reserved', 'staged') AND expires_at > ${clock}
        ) + ?4 <= ${proofLimit}`,
        params: [...selected, count],
        error: { code: "SLOT_LIMIT", message: "This month can have up to 60 current supporting files." },
      },
    ],
    statements: [db.prepare(`
      INSERT INTO review_upload_operations (
        owner_id, company_id, period, operation_id, idempotency_key, payload_fingerprint, kind, target_slot_id,
        expected_predecessor_id, batch_id, item_id, state, result, expires_at
      )
      SELECT ?1, ?2, ?3, json_extract(i.value, '$.operationId'),
        'reservation:' || json_extract(i.value, '$.operationId'), 'reserved',
        json_extract(i.value, '$.kind'), json_extract(i.value, '$.slotId'), f.file_version_id,
        ?4, json_extract(i.value, '$.itemId'), 'reserved',
        json_object('filename', json_extract(i.value, '$.filename')), ${newExpiry}
      FROM json_each(?5) AS i
      LEFT JOIN review_file_versions AS f ON f.owner_id = ?1 AND f.company_id = ?2 AND f.period = ?3
        AND f.slot_id = json_extract(i.value, '$.replaceSlotId') AND f.current = 1
    `).bind(...selected, request.batchId, payload)],
    operation: {
      idempotencyKey: idempotency,
      kind: "batch",
      payloadFingerprint: await operationFingerprint(request),
      result: { batchId: request.batchId, items: items.map(({ itemId, slotId }) => ({ itemId, slotId })) },
    },
  });
}

type UploadState = "reserved" | ReviewOperation["stage"];
type UploadTracking = {
  operationId: string;
  idempotencyKey: string;
  payloadFingerprint: string;
  kind: FileKind | "sample";
  targetSlotId: string;
  expectedPredecessorId: string | null;
  expectedGeneration: string | null;
  stagedObjectId: string | null;
  state: UploadState;
  result: string | null;
  error: string | null;
  filename: string | null;
  active: number;
};

function readTracking(db: D1Database, scope: StoredReviewScope, identifier: string, itemId?: string) {
  const where = itemId === undefined ? "operation_id = ?4" : "batch_id = ?4 AND item_id = ?5";
  return db.prepare(`
    SELECT operation_id AS operationId, idempotency_key AS idempotencyKey, payload_fingerprint AS payloadFingerprint,
      kind, target_slot_id AS targetSlotId, expected_predecessor_id AS expectedPredecessorId,
      expected_generation AS expectedGeneration, staged_object_id AS stagedObjectId, state, result, error,
      json_extract(result, '$.filename') AS filename, coalesce(expires_at > ${clock}, 0) AS active
    FROM review_upload_operations WHERE ${scopeFilter} AND ${where} AND kind IN ('statement', 'proof', 'sample')
  `).bind(...scopeArgs(scope), identifier, ...(itemId === undefined ? [] : [itemId])).first<UploadTracking>();
}

function completedUpload(row: UploadTracking): ReviewResult<ProofReceipt | StagedOperationReceipt> | null {
  if (row.kind === "proof" && row.state === "applied" && row.result) {
    return { ok: true, data: JSON.parse(row.result) as ProofReceipt };
  }
  if (row.kind === "statement" && ["validating", "awaiting_confirmation", "applied", "failed", "cancelled"].includes(row.state)) {
    if (row.error && (JSON.parse(row.error) as ReviewError).message === expired.message) return fail(expired);
    return { ok: true, data: { operationId: row.operationId } };
  }
  return null;
}

function reservationCondition(scope: StoredReviewScope, row: UploadTracking, state: "reserved" | "staged"): ReviewCondition {
  return {
    sql: `EXISTS (SELECT 1 FROM review_upload_operations
      WHERE ${scopeFilter} AND operation_id = ?4 AND state = ?5 AND expires_at > ${clock})`,
    params: [...scopeArgs(scope), row.operationId, state],
    error: expired,
  };
}

function currentPredecessor(scope: StoredReviewScope, row: UploadTracking): ReviewCondition {
  return {
    sql: `(SELECT file_version_id FROM review_file_versions WHERE ${scopeFilter}
      AND slot_id = ?4 AND current = 1 AND kind = ?5) IS ?6`,
    params: [...scopeArgs(scope), row.targetSlotId, row.kind, row.expectedPredecessorId],
    error: stale,
  };
}

function mimeType(kind: FileKind, bytes: ArrayBuffer, file: File): string | null {
  const data = new Uint8Array(bytes);
  const has = (...magic: number[]) => magic.every((byte, i) => data[i] === byte);
  if (has(37, 80, 68, 70, 45)) return "application/pdf";
  if (kind === "proof") {
    if (has(255, 216, 255)) return "image/jpeg";
    if (has(137, 80, 78, 71, 13, 10, 26, 10)) return "image/png";
    // Blank files have no signature. Keep blank files in a supported format for review.
    if (data.length === 0) {
      if (/\.pdf$/i.test(file.name)) return "application/pdf";
      if (/\.jpe?g$/i.test(file.name)) return "image/jpeg";
      if (/\.png$/i.test(file.name)) return "image/png";
    }
    return null;
  }
  if (file.type !== "text/csv" && !/\.csv$/i.test(file.name)) return null;
  try {
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    for (const character of decoded) {
      const code = character.charCodeAt(0);
      if (code < 32 && character !== "\r" && character !== "\n" && character !== "\t") return null;
    }
    return "text/csv";
  } catch {
    return null;
  }
}

function toHex(data: ArrayBuffer) {
  return Array.from(new Uint8Array(data), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function stageBytes(bucket: R2Bucket, objectId: string, bytes: ArrayBuffer, digest: string, contentType: string) {
  const key = objectKey(objectId);
  const put = await bucket.put(key, bytes, {
    onlyIf: { etagDoesNotMatch: "*" }, sha256: digest, httpMetadata: { contentType },
  });
  const saved = put ?? await bucket.head(key);
  if (!saved || saved.size !== bytes.byteLength || saved.httpMetadata?.contentType !== contentType) return false;
  if (saved.checksums.sha256) return toHex(saved.checksums.sha256) === digest;
  const body = await bucket.get(key);
  return body !== null && toHex(await crypto.subtle.digest("SHA-256", await body.arrayBuffer())) === digest;
}

async function claimReviewUpload(
  db: D1Database, scope: StoredReviewScope, row: UploadTracking, key: string, fingerprint: string,
) {
  return publishReviewMutation(db, scope, {
    conditions: [
      reservationCondition(scope, row, "reserved"),
      currentPredecessor(scope, row),
      {
        sql: `NOT EXISTS (SELECT 1 FROM review_upload_operations WHERE ${scopeFilter} AND idempotency_key = ?4)`,
        params: [...scopeArgs(scope), key],
        error: mismatch,
      },
    ],
    statements: [db.prepare(`
      UPDATE review_upload_operations SET state = 'staged',
        idempotency_key = ?4, payload_fingerprint = ?5, staged_object_id = ?6,
        expected_generation = (SELECT statement_generation FROM review_months WHERE ${scopeFilter}),
        expires_at = ${newExpiry}, updated_at = ${clock}
      WHERE ${scopeFilter} AND operation_id = ?7
    `).bind(...scopeArgs(scope), key, fingerprint, crypto.randomUUID(), row.operationId)],
  });
}

async function finalizeReviewUpload(
  db: D1Database, scope: StoredReviewScope, row: UploadTracking,
  input: { filename: string; contentType: string; sizeBytes: number; digest: string; objectId: string },
): Promise<ReviewResult<ProofReceipt | StagedOperationReceipt>> {
  const proof = row.kind === "proof";
  const month = await readReviewMonth(db, scope);
  const generation = proof ? month.statementGeneration : row.expectedGeneration;
  const selected = scopeArgs(scope);
  const proofReceipt = {
    operationId: row.operationId, slotId: row.targetSlotId, fileVersionId: input.objectId,
    storage: "available", check: "queued",
  } as const;
  const statements: D1PreparedStatement[] = [];
  if (proof && row.expectedPredecessorId) {
    statements.push(db.prepare(`
      UPDATE review_file_versions SET current = 0 WHERE ${scopeFilter} AND file_version_id = ?4 AND current = 1
    `).bind(...selected, row.expectedPredecessorId));
  }
  statements.push(
    db.prepare(`
      INSERT INTO review_file_versions (
        owner_id, company_id, period, file_version_id, kind, slot_id, version, filename, content_type, size_bytes,
        digest, object_key, storage, predecessor_id, current
      ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, coalesce((
        SELECT max(version) + 1 FROM review_file_versions WHERE ${scopeFilter} AND slot_id = ?6
      ), 1), ?8, ?9, ?10, ?11, ?12, ?13, ?7, ?14)
    `).bind(...selected, input.objectId, row.kind, row.targetSlotId, row.expectedPredecessorId, input.filename,
      input.contentType, input.sizeBytes, input.digest, objectKey(input.objectId), proof ? "available" : "staged", proof ? 1 : 0),
    prepareReviewJob(db, scope, {
      kind: proof ? "extract" : "parse", jobId: input.objectId, fileVersionId: input.objectId,
      inputGeneration: generation, inputRevision: month.revision + 1,
    }),
  );
  if (!proof) {
    statements.push(db.prepare(`
      UPDATE review_upload_operations SET state = 'validating', updated_at = ${clock}, expires_at = ${newExpiry}
      WHERE ${scopeFilter} AND operation_id = ?4
    `).bind(...selected, row.operationId));
  } else if (generation) {
    statements.push(db.prepare(`
      UPDATE review_bank_lines SET proof_state = 'provisional'
      WHERE ${scopeFilter} AND generation = ?4
    `).bind(...selected, generation));
  }

  const published = await publishReviewMutation(db, scope, {
    expectedGeneration: generation,
    conditions: [reservationCondition(scope, row, "staged"), currentPredecessor(scope, row)],
    statements,
    operation: proof ? {
      idempotencyKey: row.idempotencyKey, payloadFingerprint: row.payloadFingerprint, operationId: row.operationId,
      existingState: "staged", kind: "proof", result: proofReceipt,
    } : undefined,
  });
  if (!published.ok) {
    const latest = await readTracking(db, scope, row.operationId);
    return (latest && completedUpload(latest)) ?? published;
  }
  return { ok: true, data: proof ? { ...proofReceipt, revision: published.data.revision } : { operationId: row.operationId } };
}

export async function uploadReviewOriginal(
  db: D1Database, bucket: R2Bucket, scope: StoredReviewScope, key: string, upload: UploadRequest,
): Promise<ReviewResult<ProofReceipt | StagedOperationReceipt>> {
  if (!isKey(key)) return reviewFailure("BAD_REQUEST", "Supply a valid Idempotency-Key.");
  if (upload.file.size > maxFileBytes) {
    return reviewFailure("BAD_REQUEST", `Use an original no larger than ${maxOriginalMiB} MiB.`);
  }
  const bytes = await upload.file.arrayBuffer();
  const filename = filenameOf(upload.file.name);
  const contentType = mimeType(upload.kind, bytes, upload.file);
  if (!contentType) return fail(unsupported);
  const digest = toHex(await crypto.subtle.digest("SHA-256", bytes));
  const fingerprint = await operationFingerprint({
    kind: upload.kind, batchId: upload.batchId, itemId: upload.itemId, filename, digest, contentType,
    replaceSlotId: upload.replaceSlotId, expectedFileVersionId: upload.expectedFileVersionId,
  });
  let row = await readTracking(db, scope, upload.batchId, upload.itemId);
  if (!row) return fail(missing);
  if (row.kind !== upload.kind || (upload.replaceSlotId ?? row.targetSlotId) !== row.targetSlotId
    || (upload.expectedFileVersionId ?? null) !== row.expectedPredecessorId) return fail(stale);
  if (row.state === "reserved") {
    if (row.filename !== filename) return fail(mismatch);
    const claimed = await claimReviewUpload(db, scope, row, key, fingerprint);
    row = await readTracking(db, scope, upload.batchId, upload.itemId);
    if (!row || row.state === "reserved") return claimed.ok ? fail(retry) : claimed;
  }
  if (row.idempotencyKey !== key || row.payloadFingerprint !== fingerprint) return fail(mismatch);
  const recorded = completedUpload(row);
  if (recorded) return recorded;
  if (row.state !== "staged" || !row.active || !row.stagedObjectId) return fail(expired);
  try {
    if (!await stageBytes(bucket, row.stagedObjectId, bytes, digest, contentType)) return fail(retry);
  } catch {
    return fail(retry);
  }
  const result = await finalizeReviewUpload(db, scope, row, {
    objectId: row.stagedObjectId, digest, contentType, filename, sizeBytes: bytes.byteLength,
  });
  if (!result.ok && !await readTracking(db, scope, row.operationId)) {
    // A month reset can retire an expired reservation while its delayed transfer is finishing.
    await bucket.delete(objectKey(row.stagedObjectId));
  }
  return result;
}

export async function readReviewUploadOperation(
  db: D1Database, scope: StoredReviewScope, operationId: string,
): Promise<ReviewResult<ReviewOperation>> {
  const row = await readTracking(db, scope, operationId);
  if (!row || row.state === "reserved") return fail(missing);
  const month = await readReviewMonth(db, scope);
  const reservationExpired = row.state === "staged" && row.active === 0;
  return {
    ok: true,
    data: {
      operationId, revision: month.revision, kind: row.kind, stage: reservationExpired ? "failed" : row.state,
      nextAction: row.state === "awaiting_confirmation" ? "confirm"
        : row.state === "validating" ? "wait"
          : row.state === "staged" ? reservationExpired ? "upload" : "retry"
            : row.state === "failed" ? "upload" : null,
      error: row.error ? JSON.parse(row.error) as ReviewError : reservationExpired ? expired : null,
    },
  };
}

function attachmentFilename(filename: string) {
  const fallback = filename.replace(/[^A-Za-z0-9._-]/g, "_") || "original";
  const encoded = encodeURIComponent(filename.toWellFormed())
    .replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

export async function downloadReviewOriginal(
  db: D1Database, bucket: R2Bucket, scope: StoredReviewScope, versionId: string,
): Promise<ReviewResult<Response>> {
  const original = await db.prepare(`
    SELECT object_key AS objectKey, filename, content_type AS contentType, size_bytes AS sizeBytes, digest
    FROM review_file_versions WHERE ${scopeFilter} AND file_version_id = ?4 AND storage = 'available'
  `).bind(...scopeArgs(scope), versionId)
    .first<{ objectKey: string; filename: string; contentType: string; sizeBytes: number; digest: string }>();
  if (!original) return fail(missing);
  const object = await bucket.get(original.objectKey);
  if (!object || object.size !== original.sizeBytes
    || (object.checksums.sha256 && toHex(object.checksums.sha256) !== original.digest)) return fail(retry);
  return { ok: true, data: new Response(object.body, { headers: {
    "Cache-Control": "private, no-store",
    "Content-Type": original.contentType,
    "Content-Length": String(original.sizeBytes),
    "Content-Disposition": attachmentFilename(original.filename),
    "X-Content-Type-Options": "nosniff",
  } }) };
}

// Keep the terminal operation as a tombstone so a late transfer can be collected on a later pass.
const abandoned = `
  o.staged_object_id IS NOT NULL AND o.kind IN ('statement', 'proof') AND (
    o.state IN ('cancelled', 'failed') OR (
      o.state IN ('staged', 'validating') AND o.expires_at <= ${clock}
      AND NOT EXISTS (SELECT 1 FROM review_check_jobs AS j
        WHERE j.owner_id = o.owner_id AND j.company_id = o.company_id AND j.period = o.period
          AND j.file_version_id = o.staged_object_id AND j.status = 'running' AND j.lease_expires_at > ${clock})
    )
  )
  AND NOT EXISTS (SELECT 1 FROM review_file_versions AS f
    WHERE f.owner_id = o.owner_id AND f.company_id = o.company_id AND f.period = o.period
      AND f.file_version_id = o.staged_object_id AND f.storage = 'available')
`;

export async function collectAbandonedReviewUploads(db: D1Database, bucket: R2Bucket, scope: StoredReviewScope) {
  const selected = scopeArgs(scope);
  const collect = db.prepare(`
    UPDATE review_upload_operations SET
      state = CASE WHEN state IN ('staged', 'validating') THEN 'failed' ELSE state END,
      error = CASE WHEN state IN ('staged', 'validating') THEN ?4 ELSE error END, updated_at = ${clock}
    WHERE ${scopeFilter}
    AND EXISTS (SELECT 1 FROM review_months WHERE ${scopeFilter} AND signed_at IS NULL)
    AND operation_id IN (
      SELECT o.operation_id FROM review_upload_operations AS o
      WHERE o.owner_id = ?1 AND o.company_id = ?2 AND o.period = ?3 AND ${abandoned}
      ORDER BY o.updated_at, o.operation_id LIMIT 4
    )
    RETURNING staged_object_id AS objectId
  `).bind(...selected, JSON.stringify(expired));
  const retireChecks = db.prepare(`
    DELETE FROM review_check_jobs AS j
    WHERE j.owner_id = ?1 AND j.company_id = ?2 AND j.period = ?3
      AND j.kind = 'parse' AND j.status IN ('queued', 'running')
      AND EXISTS (SELECT 1 FROM review_months WHERE ${scopeFilter} AND signed_at IS NULL)
      AND EXISTS (
        SELECT 1 FROM review_upload_operations AS o
        WHERE o.owner_id = j.owner_id AND o.company_id = j.company_id AND o.period = j.period
          AND o.staged_object_id = j.file_version_id AND o.kind = 'statement'
          AND o.state IN ('failed', 'cancelled')
      )
  `).bind(...selected);
  const [collected] = await db.batch<{ objectId: string }>([collect, retireChecks]);
  if (collected.results.length) await bucket.delete(collected.results.map(({ objectId }) => objectKey(objectId)));
}
