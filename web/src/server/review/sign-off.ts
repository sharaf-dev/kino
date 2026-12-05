import type { ReviewResult, SignOffReceipt, SignOffRequest, StoredReviewScope } from "../../review/contract";
import { operationFingerprint, publishReviewMutation, reviewFailure } from "./guard";
import { currentReviewJobInput } from "./jobs";

// Aliases o and m refer to an upload operation and its review month.
export const unsettledReviewUpload = `o.kind IN ('statement', 'proof', 'sample')
  AND o.state IN ('reserved', 'staged', 'validating', 'awaiting_confirmation')
  AND (o.expires_at IS NULL OR o.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  AND (o.state = 'reserved' OR o.expected_generation IS m.statement_generation)`;

export function readSignOffRequest(value: unknown): SignOffRequest | null {
  if (!value || typeof value !== "object" || !("confirmed" in value) || value.confirmed !== true
    || !("expectedRevision" in value) || typeof value.expectedRevision !== "number"
    || !Number.isSafeInteger(value.expectedRevision) || value.expectedRevision < 0) return null;
  return { expectedRevision: value.expectedRevision, confirmed: true };
}

export async function signOffReview(
  db: D1Database, scope: StoredReviewScope, accountant: string, request: SignOffRequest, idempotencyKey: string,
): Promise<ReviewResult<SignOffReceipt>> {
  if (!readSignOffRequest(request) || !/^[A-Za-z0-9._~-]{1,160}$/.test(idempotencyKey)) {
    return reviewFailure("BAD_REQUEST", "Confirm the displayed revision and supply an idempotency key.");
  }
  const args = [scope.ownerId, scope.companyId, scope.period] as const;
  const signedAt = new Date().toISOString();
  const scopeMonth = "m.owner_id = ? AND m.company_id = ? AND m.period = ?";
  const activeLine = `
    b.owner_id = m.owner_id AND b.company_id = m.company_id AND b.period = m.period AND b.generation = m.statement_generation
  `;
  return publishReviewMutation(db, scope, {
    expectedRevision: request.expectedRevision,
    operation: { kind: "sign_off", idempotencyKey, payloadFingerprint: await operationFingerprint(request), result: { signedAt } },
    conditions: [
      {
        sql: `EXISTS (SELECT 1 FROM review_months AS m WHERE ${scopeMonth}
          AND m.statement_file_version_id IS NOT NULL AND EXISTS (SELECT 1 FROM review_bank_lines AS b WHERE ${activeLine}))`,
        params: args, error: { code: "CHECKS_PENDING", message: "Import a statement before signing off." },
      },
      {
        sql: `EXISTS (SELECT 1 FROM review_months AS m WHERE ${scopeMonth}
          AND NOT EXISTS (SELECT 1 FROM review_bank_lines AS b WHERE ${activeLine} AND b.proof_state = 'provisional')
          AND NOT EXISTS (SELECT 1 FROM review_check_jobs AS j
            WHERE j.owner_id = m.owner_id AND j.company_id = m.company_id AND j.period = m.period
            AND j.status IN ('queued', 'running', 'failed') AND ${currentReviewJobInput})
          AND NOT EXISTS (SELECT 1 FROM review_upload_operations AS o
            WHERE o.owner_id = m.owner_id AND o.company_id = m.company_id AND o.period = m.period
            AND ${unsettledReviewUpload}))`,
        params: args, error: { code: "CHECKS_PENDING", message: "Finish outstanding uploads and checks before signing off." },
      },
      {
        sql: `NOT EXISTS (SELECT 1 FROM review_months AS m JOIN review_bank_lines AS b ON ${activeLine}
          WHERE ${scopeMonth} AND b.review_category IS NOT NULL)`,
        params: args, error: { code: "OPEN_LINES", message: "Resolve the remaining review lines before signing off." },
      },
    ],
    statements: [
      db.prepare(`
        INSERT INTO review_sign_offs (owner_id, company_id, period, generation, checked_revision, signed_at, signed_by)
        SELECT owner_id, company_id, period, statement_generation, revision, ?4, ?5
        FROM review_months WHERE owner_id = ?1 AND company_id = ?2 AND period = ?3
      `).bind(...args, signedAt, accountant),
      db.prepare(`
        UPDATE review_months SET signed_at = ?4, signed_by = ?5
        WHERE owner_id = ?1 AND company_id = ?2 AND period = ?3
      `).bind(...args, signedAt, accountant),
    ],
  });
}
