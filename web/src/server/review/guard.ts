import { isSameOrigin } from "../../../app/api/auth/response";
import { getD1Binding } from "../../../db";
import type { reviewUploadOperations } from "../../../db/schema";
import type { ReviewError, ReviewErrorResponse, ReviewResult, ReviewScope, StoredReviewScope } from "../../review/contract";
import { withAccountantApi } from "../access/accountant";
import type { KinoSession } from "../session";

type ReviewOperationRow = typeof reviewUploadOperations.$inferSelect;
type OperationState = ReviewOperationRow["state"];
type OperationKind = ReviewOperationRow["kind"];
type BindValue = string | number | null;

export type ReviewContext = {
  db: D1Database;
  scope: StoredReviewScope;
  accountant: KinoSession;
};

const errorStatus: Record<ReviewError["code"], number> = {
  ACCESS_DENIED: 403,
  BAD_REQUEST: 400,
  NOT_FOUND: 404,
  UNSUPPORTED_MEDIA_TYPE: 415,
  INVALID_STATEMENT: 422,
  INVALID_ALLOCATION: 422,
  INVALID_DECISION: 422,
  INVALID_DRAFT: 422,
  STALE_REVISION: 409,
  SELECTION_CHANGED: 409,
  CONFIRMATION_REQUIRED: 409,
  SLOT_LIMIT: 409,
  MONTH_LOCKED: 409,
  OPEN_LINES: 409,
  CHECKS_PENDING: 409,
  IDEMPOTENCY_CONFLICT: 409,
  SERVICE_UNAVAILABLE: 503,
};

const notFound = { code: "NOT_FOUND", message: "The requested review was not found." } as const;
const stale = { code: "STALE_REVISION", message: "This review changed. Refresh and try again." } as const;
const locked = { code: "MONTH_LOCKED", message: "This month has been signed off." } as const;
const operationConflict = {
  code: "IDEMPOTENCY_CONFLICT",
  message: "This operation key is already in use.",
} as const;
const unavailable = {
  code: "SERVICE_UNAVAILABLE",
  message: "Review storage is temporarily unavailable. Try again.",
  retry: true,
} as const;

export function reviewJson(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export function reviewError(error: ReviewErrorResponse["error"]) {
  return reviewJson({ error }, error.code === "SIGN_IN_REQUIRED" ? 401 : errorStatus[error.code]);
}

export function reviewFailure(
  code: ReviewError["code"],
  message: string,
  details?: Omit<ReviewError, "code" | "message">,
): ReviewResult<never> {
  return { ok: false, error: { ...details, code, message } };
}

export function withReviewApi(
  request: Request,
  review: ReviewScope,
  handle: (context: ReviewContext) => Response | Promise<Response>,
): Promise<Response> {
  return withAccountantApi(async (accountant) => {
    if (request.method !== "GET" && request.method !== "HEAD" && !isSameOrigin(request)) {
      return reviewError({ code: "ACCESS_DENIED", message: "Requests must come from this site." });
    }
    if (!review.companyId || !/^(?!0000)[0-9]{4}-(?:0[1-9]|1[0-2])$/.test(review.period)
      || review.period.length !== 7) {
      return reviewError({ code: "BAD_REQUEST", message: "Choose a company and a valid review month." });
    }

    try {
      const db = getD1Binding();
      const scope = { ownerId: accountant.userId, companyId: review.companyId, period: review.period };
      const company = await db.prepare("SELECT 1 FROM companies WHERE owner_id = ? AND company_id = ?")
        .bind(scope.ownerId, scope.companyId).first();
      if (!company) return reviewError(notFound);
      const response = await handle({ db, scope, accountant });
      const headers = new Headers(response.headers);
      headers.set("Cache-Control", "private, no-store");
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    } catch {
      return reviewError(unavailable);
    }
  });
}

type MonthRow = {
  revision: number;
  statementGeneration: string | null;
  statementFileVersionId: string | null;
  statementSource: "csv" | "pdf" | null;
  openingBalanceSen: number | null;
  closingBalanceSen: number | null;
  signedAt: string | null;
  signedBy: string | null;
};

export async function readReviewMonth(db: D1Database, scope: StoredReviewScope): Promise<MonthRow> {
  return await db.prepare(`
    SELECT revision, statement_generation AS statementGeneration,
      statement_file_version_id AS statementFileVersionId, statement_source AS statementSource,
      opening_balance_sen AS openingBalanceSen, closing_balance_sen AS closingBalanceSen,
      signed_at AS signedAt, signed_by AS signedBy
    FROM review_months WHERE owner_id = ? AND company_id = ? AND period = ?
  `).bind(scope.ownerId, scope.companyId, scope.period).first<MonthRow>() ?? {
    revision: 0, statementGeneration: null, statementFileVersionId: null, statementSource: null,
    openingBalanceSen: null, closingBalanceSen: null, signedAt: null, signedBy: null,
  };
}

export function prepareReviewMonth(db: D1Database, scope: StoredReviewScope) {
  return db.prepare(`
    INSERT INTO review_months (owner_id, company_id, period)
    SELECT owner_id, company_id, ?3 FROM companies WHERE owner_id = ?1 AND company_id = ?2
    ON CONFLICT (owner_id, company_id, period) DO NOTHING
  `).bind(scope.ownerId, scope.companyId, scope.period);
}

export function prepareReviewSummary(db: D1Database, scope: StoredReviewScope) {
  return db.prepare(`
    INSERT INTO company_month_summaries
      (owner_id, company_id, period, transaction_count, supporting_document_count)
    SELECT m.owner_id, m.company_id, m.period,
      (SELECT count(*) FROM review_bank_lines AS b
        WHERE b.owner_id = m.owner_id AND b.company_id = m.company_id AND b.period = m.period
          AND b.generation = m.statement_generation),
      (SELECT count(*) FROM review_file_versions AS f
        WHERE f.owner_id = m.owner_id AND f.company_id = m.company_id AND f.period = m.period
          AND f.kind = 'proof' AND f.current = 1 AND f.storage = 'available')
    FROM review_months AS m WHERE m.owner_id = ? AND m.company_id = ? AND m.period = ?
    ON CONFLICT (owner_id, company_id, period) DO UPDATE SET
      transaction_count = excluded.transaction_count,
      supporting_document_count = excluded.supporting_document_count
  `).bind(scope.ownerId, scope.companyId, scope.period);
}

function prepareCarryReviewRecompute(db: D1Database, scope: StoredReviewScope) {
  // Recomputes can only publish against the exact revision they read. Keep the newest
  // unsettled work actionable after a different publication changes that revision.
  return db.prepare(`
    INSERT INTO review_check_jobs
      (owner_id, company_id, period, job_id, kind, input_revision, input_generation, status, attempt, last_error)
    SELECT j.owner_id, j.company_id, j.period, ?4, 'recompute', m.revision + 1, j.input_generation,
      CASE WHEN j.status = 'failed' THEN 'failed' ELSE 'queued' END, j.attempt, j.last_error
    FROM review_months AS m
    JOIN review_check_jobs AS j ON j.owner_id = m.owner_id AND j.company_id = m.company_id
      AND j.period = m.period AND j.input_generation = m.statement_generation AND j.kind = 'recompute'
    WHERE m.owner_id = ?1 AND m.company_id = ?2 AND m.period = ?3 AND m.signed_at IS NULL
      AND j.input_revision = (
        SELECT max(latest.input_revision) FROM review_check_jobs AS latest
        WHERE latest.owner_id = j.owner_id AND latest.company_id = j.company_id AND latest.period = j.period
          AND latest.input_generation = j.input_generation AND latest.kind = 'recompute'
      )
      AND j.input_revision <= m.revision AND j.status IN ('queued', 'running', 'failed')
    ON CONFLICT DO NOTHING
  `).bind(scope.ownerId, scope.companyId, scope.period, crypto.randomUUID());
}

export type ReviewOperationRecord = Pick<ReviewOperationRow,
  "operationId" | "idempotencyKey" | "payloadFingerprint" | "kind" | "state"
    | "targetSlotId" | "expectedPredecessorId" | "expectedGeneration" | "batchId" | "itemId"
    | "stagedObjectId" | "result" | "error" | "expiresAt"
>;

export async function readReviewOperation(
  db: D1Database,
  scope: StoredReviewScope,
  idempotencyKey: string,
): Promise<ReviewOperationRecord | null> {
  const row = await db.prepare(`
    SELECT operation_id AS operationId, idempotency_key AS idempotencyKey,
      payload_fingerprint AS payloadFingerprint, kind, state, target_slot_id AS targetSlotId,
      expected_predecessor_id AS expectedPredecessorId, expected_generation AS expectedGeneration,
      batch_id AS batchId, item_id AS itemId, staged_object_id AS stagedObjectId,
      result, error, expires_at AS expiresAt
    FROM review_upload_operations
    WHERE owner_id = ? AND company_id = ? AND period = ? AND idempotency_key = ?
  `).bind(scope.ownerId, scope.companyId, scope.period, idempotencyKey)
    .first<Omit<ReviewOperationRecord, "result" | "error"> & { result: string | null; error: string | null }>();
  if (!row) return null;
  return {
    ...row,
    result: row.result ? JSON.parse(row.result) as object : null,
    error: row.error ? JSON.parse(row.error) as ReviewError : null,
  };
}

/** Fingerprint a JSON payload. Include the file digest for operations with binary inputs. */
export async function operationFingerprint(value: unknown) {
  const serialized = JSON.stringify(value, (_key, item: unknown) => {
    if (item === null || typeof item !== "object" || Array.isArray(item)) return item;
    return Object.fromEntries(Object.entries(item).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0));
  });
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(serialized));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export type ReviewCondition = {
  /** Boolean SQL expression with bound parameters, supplied by a trusted server handler. */
  sql: string;
  params?: readonly BindValue[];
  error: ReviewError;
};

export type PublicationOperation<T extends object> = {
  idempotencyKey: string;
  payloadFingerprint: string;
  kind: OperationKind;
  result?: T;
  operationId?: string;
  /** Set when completing the same previously staged operation. */
  existingState?: Exclude<OperationState, "applied" | "cancelled" | "failed">;
};

export type ReviewPublication<T extends object> = {
  expectedRevision?: number;
  expectedGeneration?: string | null;
  conditions?: readonly ReviewCondition[];
  /** Domain statements must scope their rows to owner, company, and period. */
  statements?: readonly D1PreparedStatement[];
  operation?: PublicationOperation<T>;
};

export type PublicationReceipt<T extends object> = T & { revision: number };

function monthGuard(scope: StoredReviewScope, predicate = "1", values: readonly BindValue[] = []) {
  return {
    sql: `EXISTS (SELECT 1 FROM review_months
      WHERE owner_id = ? AND company_id = ? AND period = ? AND (${predicate}))`,
    params: [scope.ownerId, scope.companyId, scope.period, ...values],
  };
}

function prepareCondition(db: D1Database, condition: ReviewCondition, marker: string) {
  // A failed SELECT throws inside D1's transaction. A zero-row write would still commit the batch.
  return db.prepare(`SELECT CASE WHEN (${condition.sql}) THEN 1 ELSE json_extract('{}', ?) END`)
    .bind(...(condition.params ?? []), marker);
}

function readReceipt<T extends object>(
  recorded: ReviewOperationRecord | null,
  operation: PublicationOperation<T>,
): ReviewResult<PublicationReceipt<T>> | null {
  if (!recorded) return null;
  if (recorded.kind !== operation.kind || recorded.payloadFingerprint !== operation.payloadFingerprint
    || (operation.existingState && recorded.operationId !== operation.operationId)) {
    return { ok: false, error: operationConflict };
  }
  if (recorded.state === "applied") {
    if (recorded.result && "revision" in recorded.result && typeof recorded.result.revision === "number") {
      return { ok: true, data: recorded.result as PublicationReceipt<T> };
    }
    return { ok: false, error: unavailable };
  }
  if (!operation.existingState || recorded.state !== operation.existingState) {
    return { ok: false, error: operationConflict };
  }
  return null;
}

function prepareOperationReceipt<T extends object>(
  db: D1Database,
  scope: StoredReviewScope,
  operation: PublicationOperation<T>,
) {
  const args = [scope.ownerId, scope.companyId, scope.period] as const;
  const result = JSON.stringify(operation.result ?? {});
  const revision = "(SELECT revision FROM review_months WHERE owner_id = ?1 AND company_id = ?2 AND period = ?3)";
  if (operation.existingState) {
    return db.prepare(`
      UPDATE review_upload_operations SET state = 'applied', result = json_set(?4, '$.revision', ${revision}),
        expires_at = NULL, error = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE owner_id = ?1 AND company_id = ?2 AND period = ?3 AND operation_id = ?5
      RETURNING result
    `).bind(...args, result, operation.operationId);
  }
  return db.prepare(`
    INSERT INTO review_upload_operations
      (owner_id, company_id, period, operation_id, idempotency_key, payload_fingerprint, kind, state, result)
    VALUES (?1, ?2, ?3, ?5, ?6, ?7, ?8, 'applied', json_set(?4, '$.revision', ${revision}))
    RETURNING result
  `).bind(...args, result, operation.operationId ?? crypto.randomUUID(),
    operation.idempotencyKey, operation.payloadFingerprint, operation.kind);
}

export async function publishReviewMutation<T extends object = Record<never, never>>(
  db: D1Database,
  scope: StoredReviewScope,
  publication: ReviewPublication<T>,
): Promise<ReviewResult<PublicationReceipt<T>>> {
  const { operation, expectedRevision, expectedGeneration } = publication;
  const conditions: ReviewCondition[] = [
    { ...monthGuard(scope), error: notFound },
    { ...monthGuard(scope, "signed_at IS NULL"), error: locked },
  ];
  if (expectedRevision !== undefined) {
    conditions.push({ ...monthGuard(scope, "revision = ?", [expectedRevision]), error: stale });
  }
  if (expectedGeneration !== undefined) {
    conditions.push({ ...monthGuard(scope, "statement_generation IS ?", [expectedGeneration]), error: stale });
  }

  const lookup = async () => operation
    ? readReceipt(await readReviewOperation(db, scope, operation.idempotencyKey), operation)
    : null;
  const args = [scope.ownerId, scope.companyId, scope.period] as const;
  try {
    const replayed = await lookup();
    if (replayed) return replayed;

    if (operation) {
      const pending = operation.existingState !== undefined;
      if (pending && !operation.operationId) {
        return { ok: false, error: operationConflict };
      }
      conditions.push({
        sql: `${pending ? "" : "NOT "}EXISTS (
          SELECT 1 FROM review_upload_operations
          WHERE owner_id = ? AND company_id = ? AND period = ? AND idempotency_key = ?
          ${pending ? "AND kind = ? AND payload_fingerprint = ? AND operation_id = ? AND state = ?" : ""}
        )`,
        params: pending
          ? [...args, operation.idempotencyKey, operation.kind, operation.payloadFingerprint,
            operation.operationId!, operation.existingState!]
          : [...args, operation.idempotencyKey],
        error: operationConflict,
      });
    }
    conditions.push(...(publication.conditions ?? []));

    const bump = db.prepare(`
      UPDATE review_months SET revision = revision + 1
      WHERE owner_id = ? AND company_id = ? AND period = ?
      RETURNING revision
    `).bind(...args);
    const statements = [
      prepareReviewMonth(db, scope),
      ...conditions.map((condition, i) => prepareCondition(db, condition, `kino_review_guard_${i}_`)),
      ...(publication.statements ?? []),
      prepareReviewSummary(db, scope),
      prepareCarryReviewRecompute(db, scope),
      bump,
    ];
    if (operation) statements.push(prepareOperationReceipt(db, scope, operation));
    const results = await db.batch<{ revision: number; result: string }>(statements);
    const last = results.at(-1)!.results[0];
    return {
      ok: true,
      data: operation ? JSON.parse(last.result) as PublicationReceipt<T> : { revision: last.revision } as PublicationReceipt<T>,
    };
  } catch (error) {
    try {
      const replayed = await lookup();
      if (replayed) return replayed;
    } catch {
      return { ok: false, error: unavailable };
    }
    const marker = error instanceof Error ? error.message.match(/kino_review_guard_(\d+)_/) : null;
    const rejected = marker && conditions[Number(marker[1])];
    return { ok: false, error: rejected ? rejected.error : unavailable };
  }
}
