import type { AssistantAnswer, AssistantMessage, AssistantRunInput, AssistantThread } from "../../review/assistant";
import type { ReviewResult, ReviewSnapshot, StoredReviewScope } from "../../review/contract";
import { operationFingerprint, readReviewMonth, reviewFailure } from "../review/guard";
import { readReviewSnapshot } from "../review/snapshot";

const scopeSql = "owner_id = ?1 AND company_id = ?2 AND period = ?3";
const scopedRevision = `coalesce((SELECT revision FROM review_months WHERE ${scopeSql}), 0)`;
const selected = `EXISTS (SELECT 1 FROM workspace_selections WHERE ${scopeSql})`;
const chunkCharacters = 96 * 1024;
const pageSize = 16;

const stale = () => reviewFailure("STALE_REVISION", "This review changed. Refresh before asking again.");
const selectionChanged = () => reviewFailure("SELECTION_CHANGED", "The selected workspace changed. Open this workspace to ask again.", { retry: true });
const busy = () => reviewFailure("IDEMPOTENCY_CONFLICT", "An assistant reply is already in progress. Try again.", { retry: true });
const incomplete = () => reviewFailure("SERVICE_UNAVAILABLE", "The assistant could not finish this reply. Try again.", { retry: true });

type Produce = (
  review: ReviewSnapshot,
  messages: AssistantMessage[],
  input: AssistantRunInput,
  signal: AbortSignal,
) => Promise<AssistantAnswer>;
type RunReceipt = { requestId: string; fingerprint: string };
type StoredChunk = { id: number; ordinal: number; evidenceKey: string; content: string };

function scopeArgs(scope: StoredReviewScope) {
  return [scope.ownerId, scope.companyId, scope.period] as const;
}

async function isSelected(db: D1Database, scope: StoredReviewScope) {
  const row = await db.prepare(`SELECT ${selected} AS active`).bind(...scopeArgs(scope)).first<{ active: number }>();
  return row?.active === 1;
}

async function currentEvidenceKey(db: D1Database, scope: StoredReviewScope, review: ReviewSnapshot) {
  const [links, edit] = await db.batch([
    db.prepare(`
      WITH active AS (
        SELECT owner_id, company_id, period, statement_generation AS generation
        FROM review_months WHERE ${scopeSql}
      )
      SELECT line_id, file_version_id, amount_sen, origin
      FROM active JOIN review_evidence_allocations USING (owner_id, company_id, period, generation)
      UNION ALL
      SELECT line_id, file_version_id, NULL, NULL
      FROM active JOIN review_evidence_candidates USING (owner_id, company_id, period, generation)
      ORDER BY line_id, file_version_id, amount_sen
    `).bind(...scopeArgs(scope)),
    db.prepare(`
      SELECT max(json_extract(result, '$.revision')) AS revision
      FROM review_upload_operations WHERE ${scopeSql} AND state = 'applied' AND kind IN ('decision', 'link')
    `).bind(...scopeArgs(scope)),
  ]);
  return operationFingerprint({
    company: review.company,
    statement: review.statement,
    rows: review.rows,
    files: review.files.map(({ check, ...file }) => ({ ...file, checked: check === "completed" })),
    signedAt: review.signedAt,
    links: links.results,
    edit: edit.results[0],
  });
}

function readOnly({ id, role, mode, content, privacy }: AssistantMessage): AssistantMessage {
  return { id, role, mode, content, ...(privacy && { privacy }) };
}

function chunksFor(messages: AssistantMessage[]) {
  const value = JSON.stringify(messages);
  const chunks: string[] = [];
  for (let start = 0; start < value.length;) {
    let end = Math.min(start + chunkCharacters, value.length);
    const next = value.charCodeAt(end);
    if (next >= 0xdc00 && next <= 0xdfff) end--;
    chunks.push(value.slice(start, end));
    start = end;
  }
  return chunks;
}

async function readTranscript(
  db: D1Database, scope: StoredReviewScope, revision: number, evidenceKey: string, includeEarlier = true,
) {
  const thread: AssistantThread = { revision, evidenceKey, messages: [], earlierMessages: [] };
  const { id: lastRun } = (await db.prepare(`
    SELECT coalesce(max(id), 0) AS id FROM review_assistant_runs WHERE ${scopeSql} AND status = 'completed'
  `).bind(...scopeArgs(scope)).first<{ id: number }>())!;
  let previous: StoredChunk | undefined;
  let parts: string[] = [];
  function appendRun() {
    if (!previous) return;
    const messages = JSON.parse(parts.join("")) as AssistantMessage[];
    if (previous.evidenceKey === evidenceKey) thread.messages.push(...messages);
    else thread.earlierMessages.push(...messages.map(readOnly));
    parts = [];
  }
  for (;;) {
    const { results } = await db.prepare(`
      SELECT r.id, r.evidence_key AS evidenceKey, c.ordinal, c.content
      FROM review_assistant_runs AS r JOIN review_assistant_chunks AS c ON c.run_id = r.id
      WHERE r.owner_id = ?1 AND r.company_id = ?2 AND r.period = ?3 AND r.status = 'completed'
        AND r.id BETWEEN ?4 AND ?6 AND (r.id, c.ordinal) > (?4, ?5)
        AND (?8 OR r.evidence_key = ?9)
      ORDER BY r.id, c.ordinal LIMIT ?7
    `).bind(...scopeArgs(scope), previous?.id ?? 0, previous?.ordinal ?? -1, lastRun, pageSize,
      includeEarlier ? 1 : 0, evidenceKey).all<StoredChunk>();
    for (const row of results) {
      if (previous && row.id !== previous.id) appendRun();
      parts.push(row.content);
      previous = row;
    }
    if (results.length < pageSize) break;
  }
  appendRun();
  return thread;
}

export async function readAssistantThread(
  db: D1Database, scope: StoredReviewScope,
): Promise<ReviewResult<AssistantThread>> {
  const review = await readReviewSnapshot(db, scope);
  if (!review) return reviewFailure("NOT_FOUND", "The requested review was not found.");
  const evidenceKey = await currentEvidenceKey(db, scope, review);
  const thread = await readTranscript(db, scope, review.revision, evidenceKey);
  if ((await readReviewMonth(db, scope)).revision !== review.revision) return stale();
  return { ok: true, data: thread };
}

async function completedRun(db: D1Database, scope: StoredReviewScope, evidenceKey: string, input: AssistantRunInput) {
  return db.prepare(`
    SELECT request_id AS requestId, fingerprint
    FROM review_assistant_runs WHERE ${scopeSql} AND evidence_key = ?4 AND status = 'completed'
      AND (request_id = ?5 OR (?6 = 'review' AND mode = 'review'))
    ORDER BY request_id = ?5 DESC LIMIT 1
  `).bind(...scopeArgs(scope), evidenceKey, input.requestId, input.mode).first<RunReceipt>();
}

async function acquireRun(
  db: D1Database, scope: StoredReviewScope, evidenceKey: string, input: AssistantRunInput,
  fingerprint: string, lease: string, now: number, expiresAt: number,
) {
  const args = [...scopeArgs(scope), evidenceKey] as const;
  const [, result] = await db.batch([
    db.prepare(`
      DELETE FROM review_assistant_runs
      WHERE ${scopeSql} AND status = 'pending' AND (expires_at <= ?4 OR revision <> ?5)
        AND ${selected} AND ${scopedRevision} = ?5
    `).bind(...scopeArgs(scope), now, input.expectedRevision),
    db.prepare(`
      INSERT INTO review_assistant_runs
        (owner_id, company_id, period, evidence_key, request_id, mode, fingerprint, revision, lease, expires_at, status)
      SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'pending'
      WHERE ${selected} AND ${scopedRevision} = ?8 AND NOT EXISTS (
        SELECT 1 FROM review_assistant_runs WHERE ${scopeSql} AND evidence_key = ?4
          AND status = 'completed' AND ?6 = 'review' AND mode = 'review'
      )
      ON CONFLICT DO NOTHING RETURNING id
    `).bind(...args, input.requestId, input.mode, fingerprint, input.expectedRevision, lease, expiresAt),
  ]);
  return (result.results[0] as { id: number } | undefined)?.id;
}

async function finishRun(
  db: D1Database, scope: StoredReviewScope, id: number, revision: number, lease: string,
  messages: AssistantMessage[],
) {
  const args = [...scopeArgs(scope), id, lease] as const;
  const ownedRun = `${scopeSql} AND id = ?4 AND lease = ?5`;
  const [run] = await db.batch([
    db.prepare(`
      UPDATE review_assistant_runs SET status = 'completed'
      WHERE ${ownedRun} AND status = 'pending' AND expires_at > ?6 AND ${scopedRevision} = ?7
      RETURNING id
    `).bind(...args, Date.now(), revision),
    ...chunksFor(messages).map((content, ordinal) => db.prepare(`
      INSERT INTO review_assistant_chunks (run_id, ordinal, content)
      SELECT id, ?6, ?7 FROM review_assistant_runs WHERE ${ownedRun} AND status = 'completed'
    `).bind(...args, ordinal, content)),
  ]);
  return run.results.length === 1;
}

export async function runReviewAssistant(
  db: D1Database, scope: StoredReviewScope, input: AssistantRunInput, produce: Produce, leaseMs: number,
  requestSignal?: AbortSignal,
): Promise<ReviewResult<AssistantThread>> {
  const review = await readReviewSnapshot(db, scope);
  if (!review) return reviewFailure("NOT_FOUND", "The requested review was not found.");
  if (!await isSelected(db, scope)) return selectionChanged();
  if (review.revision !== input.expectedRevision) return stale();
  if (input.mode === "review" && (review.checks.pending || review.checks.provisional)) {
    return reviewFailure("CHECKS_PENDING", "Wait for the current checks to finish before reviewing.", { retry: true });
  }

  const evidenceKey = await currentEvidenceKey(db, scope, review);
  const fingerprint = await operationFingerprint([input.mode, input.question]);
  async function response() {
    const thread = await readAssistantThread(db, scope);
    if (!await isSelected(db, scope)) return selectionChanged();
    return thread.ok && thread.data.revision !== input.expectedRevision ? stale() : thread;
  }
  async function replay() {
    const receipt = await completedRun(db, scope, evidenceKey, input);
    if (!receipt) return null;
    if (receipt.requestId === input.requestId && receipt.fingerprint !== fingerprint) {
      return reviewFailure("IDEMPOTENCY_CONFLICT", "This assistant request ID is already in use.");
    }
    return response();
  }
  const prior = await replay();
  if (prior) return prior;

  const lease = crypto.randomUUID();
  const now = Date.now();
  const id = await acquireRun(db, scope, evidenceKey, input, fingerprint, lease, now, now + leaseMs);
  if (id === undefined) {
    if (!await isSelected(db, scope)) return selectionChanged();
    if ((await readReviewMonth(db, scope)).revision !== input.expectedRevision) return stale();
    return await replay() ?? busy();
  }

  try {
    const thread = await readTranscript(db, scope, review.revision, evidenceKey, false);
    if ((await readReviewMonth(db, scope)).revision !== review.revision) return stale();
    const pending = await db.prepare(`
      SELECT 1 FROM review_assistant_runs WHERE ${scopeSql} AND id = ?4 AND lease = ?5 AND status = 'pending'
    `).bind(...scopeArgs(scope), id, lease).first();
    if (!pending) return selectionChanged();
    const remaining = now + leaseMs - Date.now();
    if (remaining <= 0) return incomplete();
    const timeout = AbortSignal.timeout(remaining);
    const signal = requestSignal ? AbortSignal.any([requestSignal, timeout]) : timeout;
    signal.throwIfAborted();
    const answer = await produce(review, thread.messages, input, signal);
    if (signal.aborted || typeof answer.answer !== "string" || !answer.answer.trim()) return incomplete();
    const messages: AssistantMessage[] = [];
    if (input.mode === "chat") messages.push({ id: crypto.randomUUID(), role: "user", mode: input.mode, content: input.question! });
    messages.push({
      id: crypto.randomUUID(), role: "assistant", mode: input.mode, content: answer.answer,
      transactionIds: answer.transactionIds, documentIds: answer.documentIds, draftItems: answer.draftItems, privacy: answer.privacy,
    });
    if (!await finishRun(db, scope, id, review.revision, lease, messages)) {
      if ((await readReviewMonth(db, scope)).revision !== review.revision) return stale();
      if (Date.now() >= now + leaseMs) return incomplete();
      return selectionChanged();
    }
    return response();
  } finally {
    await db.prepare(`
      DELETE FROM review_assistant_runs WHERE ${scopeSql} AND id = ?4 AND lease = ?5 AND status = 'pending'
    `).bind(...scopeArgs(scope), id, lease).run().catch(() => {});
  }
}
