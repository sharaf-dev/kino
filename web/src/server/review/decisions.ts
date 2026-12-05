import {
  accountingCategories, type AllocationInput, type DecisionAction, type DecisionRequest, type LineReceipt,
  type LinkRequest, type ReviewDecision, type ReviewLineDetail, type ReviewResult, type StoredReviewScope,
} from "../../review/contract";
import { allocateReview, statementKind } from "./allocate";
import {
  operationFingerprint, publishReviewMutation, readReviewMonth, readReviewOperation, reviewFailure,
} from "./guard";
import { readReviewLineDetail } from "./line-detail";
import { prepareReviewRecompute, readReviewMatchInput } from "./recompute";

const keyPattern = /^[A-Za-z0-9._~-]{1,160}$/;
const actions: readonly DecisionAction[] = ["resolve", "dismiss", "assume"];
const scopeSql = "owner_id = ?1 AND company_id = ?2 AND period = ?3";
const argsFor = (scope: StoredReviewScope) => [scope.ownerId, scope.companyId, scope.period] as const;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function readDecisionRequest(value: unknown): DecisionRequest | null {
  if (!record(value) || !isRevision(value.expectedRevision)) return null;
  if (value.category !== undefined && !accountingCategories.some((category) => category === value.category)) return null;
  if (value.decision !== undefined && !actions.some((action) => action === value.decision)) return null;
  if (value.note !== undefined && (typeof value.note !== "string" || value.note.length > 4_000)) return null;
  if (value.category === undefined && value.decision === undefined && value.note === undefined) return null;
  return value as DecisionRequest;
}

export function readLinkRequest(value: unknown): LinkRequest | null {
  if (!record(value) || !isRevision(value.expectedRevision) || (value.mode !== "auto" && value.mode !== "manual")
    || !Array.isArray(value.allocations) || value.allocations.length > 60 || (value.mode === "auto" && value.allocations.length)) return null;
  const visited = new Set<string>();
  const allocations: AllocationInput[] = [];
  for (const allocation of value.allocations) {
    if (!record(allocation) || typeof allocation.fileVersionId !== "string" || !keyPattern.test(allocation.fileVersionId)
      || visited.has(allocation.fileVersionId) || !isRevision(allocation.amountSen) || allocation.amountSen === 0) return null;
    visited.add(allocation.fileVersionId);
    allocations.push({ fileVersionId: allocation.fileVersionId, amountSen: allocation.amountSen });
  }
  return { expectedRevision: value.expectedRevision, mode: value.mode, allocations };
}

async function prepareLineWrite(
  db: D1Database, scope: StoredReviewScope, lineId: string, idempotencyKey: string, kind: "decision" | "link",
  input: DecisionRequest | LinkRequest,
) {
  if (!keyPattern.test(idempotencyKey)) return reviewFailure("BAD_REQUEST", "Supply an idempotency key for the update.");
  const payloadFingerprint = await operationFingerprint({ lineId, input });
  const operation = { idempotencyKey, kind, payloadFingerprint };
  async function readReplay(): Promise<ReviewResult<{ mode: "replay"; receipt: LineReceipt }> | null> {
    const prior = await readReviewOperation(db, scope, idempotencyKey);
    if (!prior) return null;
    if (prior.kind !== kind || prior.payloadFingerprint !== payloadFingerprint || prior.state !== "applied") {
      return reviewFailure("IDEMPOTENCY_CONFLICT", "This review operation key is already in use.");
    }
    if (!prior.result || !("line" in prior.result) || !("revision" in prior.result)) {
      return reviewFailure("SERVICE_UNAVAILABLE", "The previous review receipt could not be read. Try again.", { retry: true });
    }
    return { ok: true, data: { mode: "replay", receipt: prior.result as LineReceipt } };
  }
  const prior = await readReplay();
  if (prior) return prior;
  const [month, detail] = await Promise.all([readReviewMonth(db, scope), readReviewLineDetail(db, scope, lineId)]);
  if (month.revision !== input.expectedRevision || detail?.revision !== input.expectedRevision) {
    const receipt = await readReplay();
    if (receipt) return receipt;
  }
  if (!detail || !month.statementGeneration) return reviewFailure("NOT_FOUND", "The requested review line was not found.");
  if (month.signedAt) return reviewFailure("MONTH_LOCKED", "This month has been signed off.");
  if (detail.revision !== input.expectedRevision || month.revision !== input.expectedRevision) {
    return reviewFailure("STALE_REVISION", "Refresh the review before editing this line.");
  }
  if (detail.row.proofState === "provisional") {
    return reviewFailure("CHECKS_PENDING", "Wait for evidence matching to finish before editing this line.");
  }
  return { ok: true, data: { mode: "write", detail, generation: month.statementGeneration, operation } } as const;
}

function provisionalLine(detail: ReviewLineDetail, request: LinkRequest): ReviewLineDetail {
  const visible = new Map([...detail.candidates, ...detail.linked].map((entry) => [entry.fileVersionId, entry]));
  return {
    ...detail, revision: detail.revision + 1, linkMode: request.mode, decisionBasis: "",
    row: { ...detail.row, proofState: "provisional" },
    linked: request.allocations.flatMap((allocation) => {
      const evidence = visible.get(allocation.fileVersionId);
      return evidence ? [{ ...allocation, file: evidence.file, availableSen: evidence.availableSen, origin: "manual" as const }] : [];
    }),
  };
}

export async function updateReviewLinks(
  db: D1Database, scope: StoredReviewScope, lineId: string, input: LinkRequest, idempotencyKey: string,
): Promise<ReviewResult<LineReceipt>> {
  const prepared = await prepareLineWrite(db, scope, lineId, idempotencyKey, "link", input);
  if (!prepared.ok) return prepared;
  if (prepared.data.mode === "replay") return { ok: true, data: prepared.data.receipt };
  const { detail, generation, operation } = prepared.data;
  if (statementKind(detail.row) !== "payment") {
    return reviewFailure("INVALID_ALLOCATION", "This bank line does not require a proof allocation.");
  }
  const { input: matchInput } = await readReviewMatchInput(db, scope, generation, input.expectedRevision);
  const line = matchInput.lines.find(({ id }) => id === lineId);
  if (!line) return reviewFailure("NOT_FOUND", "The requested review line was not found.");

  if (input.mode === "manual" && input.allocations.length) {
    const allowed = new Map([...detail.candidates, ...detail.linked].map(({ fileVersionId, availableSen }) => [fileVersionId, availableSen]));
    const problem = input.allocations.some(({ fileVersionId, amountSen }) => amountSen > (allowed.get(fileVersionId) ?? 0));
    line.manualAllocations = input.allocations;
    const result = allocateReview(matchInput).lines.find(({ lineId: matchedId }) => matchedId === lineId);
    if (problem || result?.allocations.length !== input.allocations.length) {
      return reviewFailure("INVALID_ALLOCATION", "Use current eligible evidence and stay within its available amount.");
    }
  }
  const selected = [...argsFor(scope), generation, lineId] as const;
  return publishReviewMutation(db, scope, {
    expectedRevision: input.expectedRevision, expectedGeneration: generation,
    operation: { ...operation, result: { line: provisionalLine(detail, input) } },
    statements: [
      db.prepare(`
        DELETE FROM review_evidence_allocations WHERE ${scopeSql} AND generation = ?4 AND line_id = ?5
      `).bind(...selected),
      db.prepare(`
        INSERT INTO review_evidence_allocations
          (owner_id, company_id, period, generation, line_id, file_version_id, amount_sen, origin)
        SELECT ?1, ?2, ?3, ?4, ?5, value->>'$.fileVersionId', value->>'$.amountSen', 'manual'
        FROM json_each(?6)
      `).bind(...selected, JSON.stringify(input.allocations)),
      db.prepare(`
        UPDATE review_bank_lines SET link_mode = CASE WHEN line_id = ?5 THEN ?6 ELSE link_mode END,
          proof_state = 'provisional' WHERE ${scopeSql} AND generation = ?4
      `).bind(...selected, input.mode),
      prepareReviewRecompute(db, scope),
    ],
  });
}

export async function updateReviewDecision(
  db: D1Database, scope: StoredReviewScope, lineId: string, actor: string, input: DecisionRequest, idempotencyKey: string,
): Promise<ReviewResult<LineReceipt>> {
  const prepared = await prepareLineWrite(db, scope, lineId, idempotencyKey, "decision", input);
  if (!prepared.ok) return prepared;
  if (prepared.data.mode === "replay") return { ok: true, data: prepared.data.receipt };
  const { detail, generation, operation } = prepared.data;

  const category = input.category ?? detail.row.category;
  const note = input.note === undefined ? detail.row.note : input.note.trim() || null;
  let decision = detail.row.decision;
  let basis: object | undefined;
  if (input.decision) {
    const verificationReference = input.decision === "resolve" && detail.row.proofState === "matched"
      ? detail.linked[0]?.fileVersionId ?? null : null;
    if (!note && !verificationReference) {
      return reviewFailure("INVALID_DECISION", "Record a verification or enter a note explaining the decision.", { lineId, field: "note" });
    }
    try {
      basis = JSON.parse(detail.decisionBasis) as object;
      if (!basis || typeof basis !== "object") throw new Error("missing basis");
    } catch {
      return reviewFailure("CHECKS_PENDING", "Wait for current evidence before recording a decision.");
    }
    decision = {
      action: input.decision, note, verificationReference,
      decidedAt: new Date().toISOString(), basisFingerprint: await operationFingerprint(basis),
    };
  }

  const selected = [...argsFor(scope), generation, lineId] as const;
  const statements = [
    db.prepare(`
      UPDATE review_bank_lines SET category = ?6, note = ?7,
        review_category = CASE WHEN ?8 = 1 THEN NULL ELSE review_category END
      WHERE ${scopeSql} AND generation = ?4 AND line_id = ?5
    `).bind(...selected, category, note, Number(Boolean(input.decision))),
  ];
  if (input.decision && decision && basis) {
    statements.push(...prepareDecision(db, selected, category, actor, decision, basis));
  }
  const line: ReviewLineDetail = {
    ...detail, revision: detail.revision + 1,
    row: { ...detail.row, category, note, decision, reviewCategory: input.decision ? null : detail.row.reviewCategory },
  };
  return publishReviewMutation(db, scope, {
    expectedRevision: input.expectedRevision, expectedGeneration: generation,
    operation: { ...operation, result: { line } },
    statements,
  });
}

function prepareDecision(
  db: D1Database, selected: readonly [string, string, string, string, string],
  category: string, actor: string, decision: ReviewDecision, basis: object,
) {
  return [
    db.prepare(`
      UPDATE review_decisions SET superseded_at = ?6
      WHERE ${scopeSql} AND generation = ?4 AND line_id = ?5 AND superseded_at IS NULL
    `).bind(...selected, decision.decidedAt),
    db.prepare(`
      INSERT INTO review_decisions (owner_id, company_id, period, generation, line_id, decision_id, action,
        verification_reference, note, assumption, category, actor, decided_at, basis_fingerprint, input_basis)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
    `).bind(...selected, crypto.randomUUID(), decision.action, decision.verificationReference, decision.note,
      decision.action === "assume" ? decision.note : null, category, actor, decision.decidedAt,
      decision.basisFingerprint, JSON.stringify(basis)),
  ];
}
