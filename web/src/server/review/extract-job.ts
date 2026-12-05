import type {
  CheckResult, ProofReader, ProofReadResult, RetryReceipt, ReviewResult, StoredReviewScope,
} from "../../review/contract";
import { downloadReviewOriginal } from "./files";
import {
  operationFingerprint, publishReviewMutation, readReviewOperation, reviewFailure,
} from "./guard";
import {
  finishReviewJob, prepareRetryReviewJob, reviewJobRetryCondition, type ReviewJobLease,
} from "./jobs";
import { proofEligibility, proofReadFailure } from "./proof-reader";

const scopeArgs = (scope: StoredReviewScope) => [scope.ownerId, scope.companyId, scope.period] as const;

type CompleteReading = Exclude<ProofReadResult, { outcome: "failed" }>;

function prepareReading(db: D1Database, scope: StoredReviewScope, fileVersionId: string, reading: CompleteReading) {
  const fields = reading.fields;
  const eligibility = proofEligibility(fields);
  return db.prepare(`
    INSERT INTO review_proof_readings (
      owner_id, company_id, period, file_version_id, reading_revision, type, date, total_sen,
      party, document_number, approval_signature, confidence, readability, usable_for_matching,
      reason, model_version, prompt_version, schema_version
    )
    SELECT ?1, ?2, ?3, ?4, revision + 1, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17
    FROM review_months WHERE owner_id = ?1 AND company_id = ?2 AND period = ?3
  `).bind(...scopeArgs(scope), fileVersionId, fields.type, fields.date.value, fields.totalSen.value,
    fields.party.value, fields.documentNumber.value,
    fields.approvalSignature.value === null ? null : Number(fields.approvalSignature.value),
    JSON.stringify({
      date: fields.date.confidence,
      totalSen: fields.totalSen.confidence,
      party: fields.party.confidence,
      documentNumber: fields.documentNumber.confidence,
      approvalSignature: fields.approvalSignature.confidence,
    }),
    fields.readability, Number(eligibility.usableForMatching), eligibility.reason,
    reading.modelVersion, reading.promptVersion, reading.schemaVersion);
}

function prepareRecompute(db: D1Database, scope: StoredReviewScope) {
  return db.prepare(`
    INSERT INTO review_check_jobs (owner_id, company_id, period, job_id, kind, input_revision, input_generation)
    SELECT owner_id, company_id, period, ?4, 'recompute', revision + 1, statement_generation
    FROM review_months WHERE owner_id = ?1 AND company_id = ?2 AND period = ?3
      AND statement_generation IS NOT NULL
    ON CONFLICT DO NOTHING
  `).bind(...scopeArgs(scope), crypto.randomUUID());
}

async function readOriginal(
  db: D1Database,
  bucket: R2Bucket | undefined,
  scope: StoredReviewScope,
  fileVersionId: string,
  reader: ProofReader | ((companyName: string) => ProofReader),
): Promise<ProofReadResult> {
  const failed = { outcome: "failed", error: proofReadFailure } as const;
  if (!bucket) return failed;
  const metadata = await db.prepare(`
    SELECT f.filename, f.content_type AS contentType, c.name AS companyName
    FROM review_file_versions AS f
    JOIN companies AS c ON c.owner_id = f.owner_id AND c.company_id = f.company_id
    WHERE f.owner_id = ? AND f.company_id = ? AND f.period = ? AND f.file_version_id = ?
      AND f.kind = 'proof' AND f.storage = 'available' AND f.current = 1
  `).bind(...scopeArgs(scope), fileVersionId)
    .first<{ filename: string; contentType: string; companyName: string }>();
  if (!metadata) return failed;

  const download = await downloadReviewOriginal(db, bucket, scope, fileVersionId);
  if (!download.ok) return failed;
  const extractor = typeof reader === "function" ? reader(metadata.companyName) : reader;
  return extractor.read({
    scope,
    file: {
      fileVersionId,
      filename: metadata.filename,
      contentType: metadata.contentType,
      bytes: await download.data.arrayBuffer(),
    },
  });
}

export async function runProofExtraction(
  db: D1Database,
  bucket: R2Bucket | undefined,
  scope: StoredReviewScope,
  lease: ReviewJobLease,
  reader: ProofReader | ((companyName: string) => ProofReader),
): Promise<CheckResult> {
  const { fileVersionId } = lease;
  if (lease.kind !== "extract" || !fileVersionId) return { published: false };

  let result: ProofReadResult;
  try {
    result = await readOriginal(db, bucket, scope, fileVersionId, reader);
  } catch {
    result = { outcome: "failed", error: proofReadFailure };
  }
  const published = await finishReviewJob(db, scope, lease, result.outcome === "failed"
    ? { outcome: "failed", error: result.error, statements: [prepareRecompute(db, scope)] }
    : {
        outcome: "completed",
        statements: [prepareReading(db, scope, fileVersionId, result), prepareRecompute(db, scope)],
      });
  return published.ok ? { published: true, revision: published.data.revision } : { published: false };
}

const conflict = () => reviewFailure("IDEMPOTENCY_CONFLICT", "This operation key is already in use.");

export async function retryProofExtraction(
  db: D1Database,
  scope: StoredReviewScope,
  fileVersionId: string,
  idempotencyKey: string,
): Promise<ReviewResult<RetryReceipt>> {
  if (!/^[A-Za-z0-9._~-]{1,160}$/.test(idempotencyKey)) {
    return reviewFailure("BAD_REQUEST", "Supply an idempotency key to retry the check.");
  }
  const payloadFingerprint = await operationFingerprint({ fileVersionId });
  const readReplay = async () => {
    const record = await readReviewOperation(db, scope, idempotencyKey);
    if (!record) return null;
    if (record.kind !== "retry" || record.payloadFingerprint !== payloadFingerprint || record.state !== "applied") {
      return conflict();
    }
    const receipt = record.result;
    if (!receipt || !("jobId" in receipt) || typeof receipt.jobId !== "string"
      || !("revision" in receipt) || typeof receipt.revision !== "number") {
      return reviewFailure("SERVICE_UNAVAILABLE", "The retry receipt could not be read. Try again.", { retry: true });
    }
    return { ok: true, data: { jobId: receipt.jobId, fileVersionId, check: "queued", revision: receipt.revision } } as const;
  };
  const replay = await readReplay();
  if (replay) return replay;

  const job = await db.prepare(`
    SELECT j.job_id AS jobId, j.status, m.signed_at AS signedAt
    FROM review_file_versions AS f
    JOIN review_months AS m ON m.owner_id = f.owner_id AND m.company_id = f.company_id AND m.period = f.period
    LEFT JOIN review_check_jobs AS j ON j.owner_id = f.owner_id AND j.company_id = f.company_id AND j.period = f.period
      AND j.kind = 'extract' AND j.file_version_id = f.file_version_id AND j.input_generation IS m.statement_generation
    WHERE f.owner_id = ? AND f.company_id = ? AND f.period = ? AND f.file_version_id = ?
      AND f.kind = 'proof' AND f.storage = 'available' AND f.current = 1
    ORDER BY j.input_revision DESC LIMIT 1
  `).bind(...scopeArgs(scope), fileVersionId)
    .first<{ jobId: string | null; status: string | null; signedAt: string | null }>();

  if (!job) {
    return await readReplay() ?? reviewFailure("NOT_FOUND", "The requested proof file was not found.");
  }
  if (job.signedAt) {
    return await readReplay() ?? reviewFailure("MONTH_LOCKED", "This month has been signed off.");
  }
  if (!job.jobId || job.status !== "failed") {
    return await readReplay() ?? reviewFailure("STALE_REVISION", "This proof has no failed check to retry.");
  }
  return publishReviewMutation(db, scope, {
    conditions: [reviewJobRetryCondition(scope, job.jobId)],
    statements: [prepareRetryReviewJob(db, scope, job.jobId)],
    operation: {
      idempotencyKey, payloadFingerprint, kind: "retry",
      result: { jobId: job.jobId, fileVersionId, check: "queued" as const },
    },
  });
}
