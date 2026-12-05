import type { ReviewResult, RevisionReceipt, StoredReviewScope } from "../../review/contract";
import { publishReviewMutation, reviewFailure } from "./guard";

const scoped = "owner_id = ?1 AND company_id = ?2 AND period = ?3";

// Remove children before their parents. Keep the month row and monotonically increasing revision
// so a request made before the reset cannot publish against a newly empty month.
const reviewTables = [
  "review_assistant_runs", "review_draft_items", "review_drafts", "review_client_responses", "review_decisions",
  "review_warnings", "review_evidence_candidates", "review_evidence_allocations", "review_bank_lines",
  "review_check_jobs", "review_sign_offs", "review_upload_operations", "review_proof_readings",
  "review_statement_generations", "review_file_versions",
] as const;

export async function cleanReviewMonth(
  db: D1Database, bucket: R2Bucket, scope: StoredReviewScope, expectedRevision: number, key: string,
): Promise<ReviewResult<RevisionReceipt>> {
  if (!/^[A-Za-z0-9._~-]{1,160}$/.test(key)) {
    return reviewFailure("BAD_REQUEST", "Supply a valid Idempotency-Key.");
  }
  const args = [scope.ownerId, scope.companyId, scope.period] as const;
  const readReceipt = () => db.prepare(`SELECT revision FROM review_cleanups
    WHERE ${scoped} AND request_key = ?4 AND object_key = ''`).bind(...args, key).first<RevisionReceipt>();
  let receipt = await readReceipt();
  if (!receipt) {
    const result = await publishReviewMutation(db, scope, {
      expectedRevision,
      conditions: [{
        // A staged upload may still be writing to R2. Once its lease expires, a late writer
        // also checks for a removed reservation before returning from uploadReviewOriginal.
        sql: `NOT EXISTS (SELECT 1 FROM review_upload_operations WHERE ${scoped}
          AND kind IN ('statement','proof') AND state = 'staged'
          AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
        params: args,
        error: { code: "CHECKS_PENDING", message: "A file is being uploaded. Try cleaning this month after the upload finishes." },
      }],
      statements: [
        db.prepare(`INSERT INTO review_cleanups (owner_id, company_id, period, request_key, revision, object_key)
          SELECT ?1, ?2, ?3, ?4, ?5, object_key FROM (
            SELECT '' AS object_key
            UNION SELECT object_key FROM review_file_versions WHERE ${scoped}
            UNION SELECT 'review-originals/' || staged_object_id FROM review_upload_operations
                  WHERE ${scoped} AND staged_object_id IS NOT NULL
          )`).bind(...args, key, expectedRevision + 1),
        db.prepare(`UPDATE review_months SET statement_generation = NULL, statement_file_version_id = NULL,
          statement_source = NULL, opening_balance_sen = NULL, closing_balance_sen = NULL WHERE ${scoped}`).bind(...args),
        ...reviewTables.map(table => db.prepare(`DELETE FROM ${table} WHERE ${scoped}`).bind(...args)),
      ],
    });
    if (result.ok) receipt = result.data;
    else {
      // A concurrent retry can observe the same receipt after its transaction has committed.
      receipt = await readReceipt();
      if (!receipt) return result;
    }
  }
  if (receipt.revision !== expectedRevision + 1) {
    return reviewFailure("IDEMPOTENCY_CONFLICT", "This cleanup key belongs to a different revision.");
  }

  // Only process immutable keys captured by a committed reset, including any unfinished older reset.
  // Commit each batch after R2 acknowledges it so a failed attempt can repeat the same deletes.
  const pending = `${scoped} AND revision <= ?4 AND object_key <> ''`;
  try {
    for (;;) {
      const batch = await db.prepare(`SELECT DISTINCT object_key FROM review_cleanups
        WHERE ${pending} LIMIT 256`).bind(...args, receipt.revision).all<{ object_key: string }>();
      const keys = batch.results.map(row => row.object_key);
      if (!keys.length) break;
      await bucket.delete(keys);
      await db.prepare(`DELETE FROM review_cleanups WHERE ${pending}
        AND object_key IN (SELECT value FROM json_each(?5))`).bind(...args, receipt.revision, JSON.stringify(keys)).run();
    }
  } catch {
    return reviewFailure("SERVICE_UNAVAILABLE", "Month records were cleared. Retry Clean data to finish removing the original files.", { retry: true });
  }
  return { ok: true, data: receipt };
}
