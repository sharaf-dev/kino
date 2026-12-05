import type { CheckKind, ReviewError, StoredReviewScope } from "../../review/contract";
import { publishReviewMutation, type ReviewCondition } from "./guard";

const nowSql = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
const scopeColumns = "owner_id, company_id, period";

type JobSource =
  | { kind: "parse" | "extract"; fileVersionId: string; inputGeneration: string | null }
  | { kind: "recompute"; fileVersionId?: null; inputGeneration: string };

export type ReviewJobInput = JobSource & {
  jobId: string;
  /** Set this to the publication's resulting revision when enqueuing a recompute. */
  inputRevision: number;
};

export type ReviewJobLease = {
  jobId: string;
  kind: CheckKind;
  inputRevision: number;
  inputGeneration: string | null;
  fileVersionId: string | null;
  attempt: number;
  leaseToken: string;
  leaseExpiresAt: string;
};

// Staged statements may be claimed before becoming current. Proof checks require the current original.
function currentJobInput(alias: "j" | "related") {
  return `
  EXISTS (
    SELECT 1 FROM review_months AS m
    WHERE m.owner_id = ${alias}.owner_id AND m.company_id = ${alias}.company_id AND m.period = ${alias}.period
      AND m.signed_at IS NULL AND m.statement_generation IS ${alias}.input_generation
      AND (${alias}.kind <> 'recompute' OR m.revision = ${alias}.input_revision)
  )
  AND (
    ${alias}.kind = 'recompute' OR EXISTS (
      SELECT 1 FROM review_file_versions AS f
      WHERE f.owner_id = ${alias}.owner_id AND f.company_id = ${alias}.company_id AND f.period = ${alias}.period
        AND f.file_version_id = ${alias}.file_version_id
        AND ((${alias}.kind = 'parse' AND f.kind = 'statement' AND f.storage = 'staged' AND EXISTS (
          SELECT 1 FROM review_upload_operations AS o
          WHERE o.owner_id = ${alias}.owner_id AND o.company_id = ${alias}.company_id AND o.period = ${alias}.period
            AND o.kind = 'statement' AND o.state = 'validating' AND o.staged_object_id = ${alias}.file_version_id
            AND (o.expires_at IS NULL OR o.expires_at > ${nowSql}
              OR (${alias}.status = 'running' AND ${alias}.lease_expires_at > ${nowSql}))
        ))
          OR (${alias}.kind = 'extract' AND f.kind = 'proof' AND f.current = 1 AND f.storage = 'available'))
    )
  )
`;
}

export const currentReviewJobInput = currentJobInput("j");

export function prepareReviewJob(db: D1Database, scope: StoredReviewScope, input: ReviewJobInput) {
  return db.prepare(`
    INSERT INTO review_check_jobs
      (${scopeColumns}, job_id, kind, input_revision, input_generation, file_version_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT DO NOTHING
  `).bind(scope.ownerId, scope.companyId, scope.period, input.jobId, input.kind,
    input.inputRevision, input.inputGeneration, input.fileVersionId ?? null);
}

export async function claimNextReviewJob(
  db: D1Database,
  scope: StoredReviewScope,
  kinds: readonly CheckKind[],
  leaseMs = 60_000,
  limits?: { active: number; activeBytes: number },
): Promise<ReviewJobLease | null> {
  if (kinds.length === 0) return null;
  if (!Number.isSafeInteger(leaseMs) || leaseMs <= 0) {
    throw new RangeError("Review job lease duration must be a positive integer.");
  }
  const token = crypto.randomUUID();
  const expiryModifier = `+${leaseMs / 1000} seconds`;
  const admission = limits ? `
    AND (
      SELECT count(*) FROM review_check_jobs AS running
      WHERE running.owner_id = j.owner_id AND running.company_id = j.company_id AND running.period = j.period
        AND running.kind = j.kind AND running.status = 'running' AND running.lease_expires_at > ${nowSql}
    ) < ?
    AND coalesce((
      SELECT sum(f.size_bytes)
      FROM review_check_jobs AS running
      JOIN review_file_versions AS f ON f.owner_id = running.owner_id AND f.company_id = running.company_id
        AND f.period = running.period AND f.file_version_id = running.file_version_id
      WHERE running.owner_id = j.owner_id AND running.company_id = j.company_id AND running.period = j.period
        AND running.kind IN ('parse', 'extract') AND running.status = 'running'
        AND running.lease_expires_at > ${nowSql}
    ), 0) + coalesce((
      SELECT f.size_bytes FROM review_file_versions AS f
      WHERE f.owner_id = j.owner_id AND f.company_id = j.company_id AND f.period = j.period
        AND f.file_version_id = j.file_version_id
    ), 0) <= ?
  ` : "";
  return db.prepare(`
    UPDATE review_check_jobs SET
      status = 'running', attempt = attempt + 1, lease_token = ?,
      lease_expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?), updated_at = ${nowSql}
    WHERE owner_id = ? AND company_id = ? AND period = ? AND job_id = (
      SELECT j.job_id FROM review_check_jobs AS j
      WHERE j.owner_id = ? AND j.company_id = ? AND j.period = ?
        AND j.kind IN (${kinds.map(() => "?").join(", ")})
        AND (j.status = 'queued' OR (j.status = 'running' AND j.lease_expires_at <= ${nowSql}))
        AND ${currentReviewJobInput}
        AND (j.kind <> 'recompute' OR NOT EXISTS (
          SELECT 1 FROM review_check_jobs AS related
          WHERE related.owner_id = j.owner_id AND related.company_id = j.company_id AND related.period = j.period
            AND related.kind IN ('parse', 'extract') AND related.status IN ('queued', 'running')
            AND ${currentJobInput("related")}
        ))
        ${admission}
      ORDER BY j.created_at, j.job_id
      LIMIT 1
    )
    RETURNING job_id AS jobId, kind, input_revision AS inputRevision, input_generation AS inputGeneration,
      file_version_id AS fileVersionId, attempt, lease_token AS leaseToken, lease_expires_at AS leaseExpiresAt
  `).bind(token, expiryModifier, scope.ownerId, scope.companyId, scope.period,
    scope.ownerId, scope.companyId, scope.period, ...kinds, ...(limits ? [limits.active, limits.activeBytes] : []))
    .first<ReviewJobLease>();
}

const lostLease = {
  code: "STALE_REVISION",
  message: "This check is no longer current. Refresh and try again.",
} as const;

type JobPublication = {
  statements?: readonly D1PreparedStatement[];
  conditions?: readonly ReviewCondition[];
} & (
  | { outcome: "completed"; error?: never }
  | { outcome: "failed"; error: ReviewError }
);

export function finishReviewJob(
  db: D1Database,
  scope: StoredReviewScope,
  lease: ReviewJobLease,
  publication: JobPublication,
) {
  const args = [scope.ownerId, scope.companyId, scope.period, lease.jobId, lease.leaseToken] as const;
  const retryRevisionIncrement = lease.kind === "recompute" && publication.outcome === "failed" ? 1 : 0;
  return publishReviewMutation(db, scope, {
    expectedGeneration: lease.inputGeneration,
    expectedRevision: lease.kind === "recompute" ? lease.inputRevision : undefined,
    conditions: [
      {
        sql: `EXISTS (SELECT 1 FROM review_check_jobs AS j
          WHERE j.owner_id = ? AND j.company_id = ? AND j.period = ? AND j.job_id = ? AND j.lease_token = ?
            AND j.status = 'running' AND j.lease_expires_at > ${nowSql}
            AND ${currentReviewJobInput})`,
        params: args,
        error: lostLease,
      },
      ...(publication.conditions ?? []),
    ],
    statements: [
      ...(publication.statements ?? []),
      db.prepare(`
        UPDATE review_check_jobs SET
          status = ?, last_error = ?, input_revision = input_revision + ?,
          lease_token = NULL, lease_expires_at = NULL, updated_at = ${nowSql}
        WHERE owner_id = ? AND company_id = ? AND period = ? AND job_id = ? AND lease_token = ?
      `).bind(publication.outcome, publication.error ? JSON.stringify(publication.error) : null,
        retryRevisionIncrement, ...args),
    ],
  });
}

const failedJob = `j.owner_id = ? AND j.company_id = ? AND j.period = ? AND j.job_id = ?
  AND j.status = 'failed' AND ${currentReviewJobInput}`;

export function reviewJobRetryCondition(scope: StoredReviewScope, jobId: string): ReviewCondition {
  return {
    sql: `EXISTS (SELECT 1 FROM review_check_jobs AS j WHERE ${failedJob})`,
    params: [scope.ownerId, scope.companyId, scope.period, jobId],
    error: lostLease,
  };
}

/** Use with reviewJobRetryCondition in publishReviewMutation. Attempts increment on the next claim. */
export function prepareRetryReviewJob(db: D1Database, scope: StoredReviewScope, jobId: string) {
  return db.prepare(`
    UPDATE review_check_jobs AS j SET status = 'queued', updated_at = ${nowSql},
      input_revision = input_revision + (kind = 'recompute')
    WHERE ${failedJob}
  `).bind(scope.ownerId, scope.companyId, scope.period, jobId);
}
