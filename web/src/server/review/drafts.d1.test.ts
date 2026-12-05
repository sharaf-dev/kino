/// <reference types="vite/client" />
/// <reference types="@cloudflare/vitest-pool-workers/types" />
import { applyD1Migrations } from "cloudflare:test";
import { expect, test, vi } from "vitest";
import { getD1Binding } from "../../../db";
import workspaceMigration from "../../../drizzle/0000_workspace.sql?raw";
import reviewMigration from "../../../drizzle/0002_month_end_review.sql?raw";
import { saveReviewDraft } from "./drafts";
import { loadReviewSample } from "./sample";

vi.mock("../access/accountant", () => ({ withAccountantApi: vi.fn() }));

test("saving newly selected assistant questions records one native activity and never revives omitted lines", async () => {
  const db = getD1Binding();
  await applyD1Migrations(db, [workspaceMigration, reviewMigration].map((raw, index) => ({
    name: `draft-migration-${index}`,
    queries: raw.split("--> statement-breakpoint").map((sql) => sql.trim()).filter(Boolean),
  })));
  const scope = { ownerId: "mei-draft", companyId: "primary", period: "2026-11" };
  await db.prepare("INSERT INTO companies (owner_id, company_id, name, contact_name) VALUES (?, ?, 'Synthetic Trading', 'Jo')")
    .bind(scope.ownerId, scope.companyId).run();
  const bucket = {
    put: async (_key: string, bytes: Uint8Array, options: R2PutOptions) => ({ size: bytes.byteLength, httpMetadata: options.httpMetadata }),
    delete: async () => {},
  } as unknown as R2Bucket;
  const sample = await loadReviewSample(db, bucket, scope, { expectedRevision: 0, replaceConfirmed: false }, "sample");
  if (!sample.ok) throw new Error(sample.error.code);
  const [included, omitted] = sample.data.rows.filter((row) => row.reviewCategory !== null);
  const input = {
    expectedRevision: sample.data.revision,
    items: [{ lineId: included.id, question: "Please send the invoice for this payment." }],
    assistantLineIds: [included.id, omitted.id],
  };
  const activity = "Applied assistant questions to the client request.";
  const saved = await saveReviewDraft(db, scope, input, "save-from-assistant");
  if (!saved.ok) throw new Error(saved.error.code);
  expect(saved.data).toMatchObject({ status: "not_sent", activity, items: input.items });
  expect(await saveReviewDraft(db, scope, input, "save-from-assistant")).toEqual(saved);
  const edited = await saveReviewDraft(db, scope, {
    expectedRevision: saved.data.revision,
    items: [{ lineId: included.id, question: "Please send a copy of the final invoice." }],
    assistantLineIds: [included.id, omitted.id],
  }, "save-later");
  if (!edited.ok) throw new Error(edited.error.code);
  expect(edited.data.activity).toBeUndefined();
  expect(edited.data.items.map(({ lineId }) => lineId)).toEqual([included.id]);
  const ledger = await db.prepare(`
    SELECT idempotency_key AS key, json_extract(result, '$.activity') AS activity
    FROM review_upload_operations WHERE owner_id = ? AND kind = 'draft' ORDER BY idempotency_key
  `).bind(scope.ownerId).all();
  expect(ledger.results).toEqual([{ key: "save-from-assistant", activity }, { key: "save-later", activity: null }]);
});
