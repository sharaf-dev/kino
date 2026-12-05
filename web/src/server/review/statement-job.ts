import type {
  CheckResult, ParsedStatement, ReviewError, ReviewOperation, ReviewResult, StatementParser, StoredReviewScope,
} from "../../review/contract";
import { collectAbandonedReviewUploads } from "./files";
import {
  operationFingerprint, publishReviewMutation, readReviewOperation, reviewFailure, type ReviewCondition,
} from "./guard";
import { finishReviewJob, type ReviewJobLease } from "./jobs";
import { statementParser } from "./statement-parser";

const scopeArgs = (scope: StoredReviewScope) => [scope.ownerId, scope.companyId, scope.period] as const;
const whereScope = "owner_id = ?1 AND company_id = ?2 AND period = ?3";
const clock = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
const stale = { code: "STALE_REVISION", message: "This statement operation changed. Refresh the review." } as const;
const missing = { code: "NOT_FOUND", message: "The requested statement upload was not found." } as const;
const unavailable = {
  code: "SERVICE_UNAVAILABLE", message: "The statement could not be checked. Upload the statement again.", retry: true,
} as const;
const conflict = { code: "IDEMPOTENCY_CONFLICT", message: "This operation key is already in use." } as const;

type StatementMetadata = Omit<ParsedStatement, "rows">;
type StatementCandidate = {
  operationId: string;
  fileVersionId: string;
  filename: string;
  contentType: string;
  objectKey: string;
  sizeBytes: number;
  digest: string;
  expectedGeneration: string | null;
  stage: ReviewOperation["stage"];
  result: string | null;
};
type CommandResult = Omit<ReviewOperation, "revision">;

function readCandidate(db: D1Database, scope: StoredReviewScope, id: string, by: "file" | "operation") {
  const match = by === "file" ? "o.staged_object_id" : "o.operation_id";
  return db.prepare(`
    SELECT o.operation_id AS operationId, f.file_version_id AS fileVersionId, f.filename,
      f.content_type AS contentType, f.size_bytes AS sizeBytes, f.digest, f.object_key AS objectKey,
      o.expected_generation AS expectedGeneration, o.state AS stage, o.result
    FROM review_upload_operations AS o
    JOIN review_file_versions AS f ON f.owner_id = o.owner_id AND f.company_id = o.company_id
      AND f.period = o.period AND f.file_version_id = o.staged_object_id AND f.kind = 'statement'
    WHERE o.owner_id = ?1 AND o.company_id = ?2 AND o.period = ?3 AND o.kind = 'statement' AND ${match} = ?4
  `).bind(...scopeArgs(scope), id).first<StatementCandidate>();
}

function candidateCondition(
  scope: StoredReviewScope, candidate: StatementCandidate, ...stages: readonly ReviewOperation["stage"][]
): ReviewCondition {
  return {
    sql: `EXISTS (
      SELECT 1 FROM review_upload_operations AS o
      JOIN review_file_versions AS f ON f.owner_id = o.owner_id AND f.company_id = o.company_id
        AND f.period = o.period AND f.file_version_id = o.staged_object_id AND f.kind = 'statement'
      WHERE o.owner_id = ?1 AND o.company_id = ?2 AND o.period = ?3 AND o.operation_id = ?4
        AND f.file_version_id = ?5 AND f.storage = 'staged' AND f.current = 0
        AND o.state IN (SELECT value FROM json_each(?6))
    )`,
    params: [...scopeArgs(scope), candidate.operationId, candidate.fileVersionId, JSON.stringify(stages)],
    error: stale,
  };
}

async function readStatementBytes(bucket: R2Bucket | undefined, candidate: StatementCandidate) {
  const stored = await bucket?.get(candidate.objectKey);
  if (!stored || stored.size !== candidate.sizeBytes) return null;
  const bytes = await stored.arrayBuffer();
  const digest = stored.checksums.sha256 ?? await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return bytes.byteLength === candidate.sizeBytes && hex === candidate.digest ? bytes : null;
}

function prepareStageStatement(db: D1Database, scope: StoredReviewScope, candidate: StatementCandidate, parsed: ParsedStatement) {
  const generation = candidate.fileVersionId;
  const selected = scopeArgs(scope);
  const encoder = new TextEncoder();
  const insertRows = (rows: string[]) => db.prepare(`
    INSERT INTO review_bank_lines (
      owner_id, company_id, period, generation, line_id, ordinal, date, description, reference,
      money_out_sen, money_in_sen, balance_sen
    )
    SELECT ?1, ?2, ?3, ?4, 'line-' || json_extract(value, '$.ordinal'),
      json_extract(value, '$.ordinal'), json_extract(value, '$.date'),
      json_extract(value, '$.description'), json_extract(value, '$.reference'),
      json_extract(value, '$.moneyOutSen'), json_extract(value, '$.moneyInSen'), json_extract(value, '$.balanceSen')
    FROM json_each(?5)
  `).bind(...selected, generation, `[${rows.join(",")}]`);
  const statements = [
    db.prepare(`
      INSERT INTO review_statement_generations (owner_id, company_id, period, generation, file_version_id)
      VALUES (?1, ?2, ?3, ?4, ?4)
    `).bind(...selected, generation),
  ];

  let buffer: string[] = [];
  let size = 2;
  for (const row of parsed.rows) {
    const item = JSON.stringify(row);
    const bytes = encoder.encode(item).byteLength + 1;
    if (buffer.length && size + bytes > 512 * 1024) {
      statements.push(insertRows(buffer));
      buffer = [];
      size = 2;
    }
    buffer.push(item);
    size += bytes;
  }
  if (buffer.length) statements.push(insertRows(buffer));
  return statements;
}

function prepareCandidateState(
  db: D1Database, scope: StoredReviewScope, candidate: StatementCandidate, state: ReviewOperation["stage"],
  result: object | null = null, error: ReviewError | null = null,
) {
  return db.prepare(`
    UPDATE review_upload_operations
    SET state = ?5, result = ?6, error = ?7, expires_at = NULL, updated_at = ${clock}
    WHERE ${whereScope} AND operation_id = ?4
  `).bind(...scopeArgs(scope), candidate.operationId, state, result ? JSON.stringify(result) : null, error ? JSON.stringify(error) : null);
}

function prepareActivateStatement(
  db: D1Database, scope: StoredReviewScope, candidate: StatementCandidate, metadata: StatementMetadata,
) {
  const args = scopeArgs(scope);
  const generation = candidate.fileVersionId;
  return [
    db.prepare(`
      UPDATE review_file_versions SET current = 0
      WHERE ${whereScope} AND kind = 'statement' AND current = 1
    `).bind(...args),
    db.prepare(`
      UPDATE review_file_versions SET storage = 'available', current = 1
      WHERE ${whereScope} AND file_version_id = ?4
    `).bind(...args, generation),
    db.prepare(`
      UPDATE review_months
      SET statement_generation = ?4, statement_file_version_id = ?4,
        statement_source = ?5, opening_balance_sen = ?6, closing_balance_sen = ?7
      WHERE ${whereScope}
    `).bind(...args, generation, metadata.source, metadata.openingBalanceSen, metadata.closingBalanceSen),
    db.prepare(`
      UPDATE review_upload_operations SET state = 'failed', error = ?5, expires_at = NULL, updated_at = ${clock}
      WHERE ${whereScope} AND kind = 'statement' AND operation_id <> ?4
        AND state IN ('validating', 'awaiting_confirmation') AND expected_generation IS NOT ?6
    `).bind(...args, candidate.operationId, JSON.stringify(stale), generation),
    db.prepare(`
      DELETE FROM review_check_jobs WHERE ${whereScope} AND kind = 'parse' AND status IN ('queued', 'running')
        AND file_version_id IN (
          SELECT staged_object_id FROM review_upload_operations
          WHERE ${whereScope} AND kind = 'statement' AND state = 'failed'
        )
    `).bind(...args),
    // Old lines, decisions, draft and responses stay scoped to their historical generation.
    db.prepare(`
      INSERT INTO review_check_jobs
        (owner_id, company_id, period, job_id, kind, input_revision, input_generation, file_version_id)
      SELECT f.owner_id, f.company_id, f.period, lower(hex(randomblob(16))), 'extract',
        m.revision + 1, ?4, f.file_version_id
      FROM review_file_versions AS f
      JOIN review_months AS m ON m.owner_id = f.owner_id AND m.company_id = f.company_id AND m.period = f.period
      WHERE f.owner_id = ?1 AND f.company_id = ?2 AND f.period = ?3
        AND f.kind = 'proof' AND f.storage = 'available' AND f.current = 1
    `).bind(...args, generation),
    db.prepare(`
      INSERT INTO review_check_jobs (owner_id, company_id, period, job_id, kind, input_revision, input_generation)
      SELECT owner_id, company_id, period, ?4, 'recompute', revision + 1, statement_generation
      FROM review_months WHERE ${whereScope}
    `).bind(...args, crypto.randomUUID()),
    prepareCandidateState(db, scope, candidate, "applied", metadata),
  ];
}

export async function runStatementParse(
  db: D1Database,
  bucket: R2Bucket | undefined,
  scope: StoredReviewScope,
  lease: ReviewJobLease,
  parser: StatementParser = statementParser,
): Promise<CheckResult> {
  if (lease.kind !== "parse" || !lease.fileVersionId) return { published: false };
  const candidate = await readCandidate(db, scope, lease.fileVersionId, "file");
  if (!candidate || candidate.stage !== "validating") return { published: false };
  const conditions = [candidateCondition(scope, candidate, "validating")];
  const bytes = await readStatementBytes(bucket, candidate).catch(() => null);
  const failure = { outcome: "invalid", error: unavailable } as const;
  const parsed = bytes
    ? await parser.parse(scope, {
        fileVersionId: candidate.fileVersionId, filename: candidate.filename, contentType: candidate.contentType, bytes,
      }).catch(() => failure)
    : failure;
  if (parsed.outcome === "invalid") {
    const failed = await finishReviewJob(db, scope, lease, {
      outcome: "failed", error: parsed.error, conditions,
      statements: [
        prepareCandidateState(db, scope, candidate, "failed", null, parsed.error),
      ],
    });
    return failed.ok ? { published: true, revision: failed.data.revision } : { published: false };
  }

  const { source, openingBalanceSen, closingBalanceSen } = parsed.statement;
  const metadata = { source, openingBalanceSen, closingBalanceSen };
  const publishNow = lease.inputGeneration === null;
  const published = await finishReviewJob(db, scope, lease, {
    outcome: "completed",
    conditions,
    statements: [
      ...prepareStageStatement(db, scope, candidate, parsed.statement),
      ...(publishNow ? prepareActivateStatement(db, scope, candidate, metadata) : [
        prepareCandidateState(db, scope, candidate, "awaiting_confirmation", metadata),
      ]),
    ],
  });
  if (published.ok && publishNow && bucket) {
    await collectAbandonedReviewUploads(db, bucket, scope).catch(() => undefined);
  }
  return published.ok ? { published: true, revision: published.data.revision } : { published: false };
}

function readMetadata(result: string | null) {
  if (!result) return null;
  const value = JSON.parse(result) as Partial<StatementMetadata>;
  if ((value.source !== "csv" && value.source !== "pdf")
    || !Number.isSafeInteger(value.openingBalanceSen) || !Number.isSafeInteger(value.closingBalanceSen)) return null;
  return value as StatementMetadata;
}

function prepareCancelStatement(db: D1Database, scope: StoredReviewScope, candidate: StatementCandidate) {
  const pendingGeneration = candidate.fileVersionId;
  const args = scopeArgs(scope);
  return [
    db.prepare(`
      DELETE FROM review_check_jobs WHERE ${whereScope} AND kind = 'parse' AND file_version_id = ?4
        AND status IN ('queued', 'running')
    `).bind(...args, pendingGeneration),
    db.prepare(`DELETE FROM review_bank_lines WHERE ${whereScope} AND generation = ?4`)
      .bind(...args, pendingGeneration),
    db.prepare(`DELETE FROM review_statement_generations WHERE ${whereScope} AND generation = ?4`)
      .bind(...args, pendingGeneration),
    prepareCandidateState(db, scope, candidate, "cancelled"),
  ];
}

export async function changeStatementOperation(
  db: D1Database,
  bucket: R2Bucket | undefined,
  scope: StoredReviewScope,
  operationId: string,
  command: "confirm" | "cancel",
  expectedRevision: number,
  idempotencyKey: string,
): Promise<ReviewResult<ReviewOperation>> {
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0
    || !/^[A-Za-z0-9._~-]{1,160}$/.test(idempotencyKey)) {
    return reviewFailure("BAD_REQUEST", "Supply the current review revision and an idempotency key.");
  }
  const payloadFingerprint = await operationFingerprint({ operationId, expectedRevision });
  const readReplay = async (): Promise<ReviewResult<ReviewOperation> | null> => {
    const receipt = await readReviewOperation(db, scope, idempotencyKey);
    if (!receipt) return null;
    if (receipt.kind !== command || receipt.payloadFingerprint !== payloadFingerprint || receipt.state !== "applied") {
      return { ok: false, error: conflict };
    }
    const result = receipt.result as ReviewOperation | null;
    return result && Number.isSafeInteger(result.revision) ? { ok: true, data: result } : { ok: false, error: unavailable };
  };

  const replay = await readReplay();
  if (replay) return replay;
  const candidate = await readCandidate(db, scope, operationId, "operation");
  if (!candidate) return await readReplay() ?? { ok: false, error: missing };
  const confirming = command === "confirm";
  const metadata = confirming ? readMetadata(candidate.result) : null;
  if (confirming ? candidate.stage !== "awaiting_confirmation" || !metadata
    : candidate.stage !== "awaiting_confirmation" && candidate.stage !== "validating") {
    return await readReplay() ?? { ok: false, error: stale };
  }
  const receipt: CommandResult = {
    operationId, kind: "statement", stage: confirming ? "applied" : "cancelled", nextAction: null, error: null,
  };
  const result = await publishReviewMutation(db, scope, {
    expectedRevision,
    expectedGeneration: confirming ? candidate.expectedGeneration : undefined,
    conditions: confirming
      ? [candidateCondition(scope, candidate, "awaiting_confirmation")]
      : [candidateCondition(scope, candidate, "validating", "awaiting_confirmation")],
    statements: metadata
      ? prepareActivateStatement(db, scope, candidate, metadata)
      : prepareCancelStatement(db, scope, candidate),
    operation: { kind: command, idempotencyKey, payloadFingerprint, result: receipt },
  });

  if (result.ok && bucket) {
    await collectAbandonedReviewUploads(db, bucket, scope).catch(() => undefined);
  }
  return result;
}
