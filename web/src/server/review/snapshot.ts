import type {
  CheckProgress, ProofReading, ReviewActions, ReviewDecision, ReviewError, ReviewFile,
  ReviewRow, ReviewScope, ReviewSnapshot, ReviewSummary, StatementSource, StoredReviewScope,
} from "../../review/contract";
import type { WorkspaceData } from "../../workspace/contract";
import { decodeWorkspaceSnapshot, prepareWorkspaceSnapshot } from "../store/read";
import { currentReviewJobInput } from "./jobs";

const now = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
const activeStaging = `o.kind IN ('statement', 'proof', 'sample')
  AND o.state IN ('staged', 'validating', 'awaiting_confirmation')
  AND (o.expires_at IS NULL OR o.expires_at > ${now})`;

type MonthSummary = {
  companyId: string;
  name: string;
  revision: number;
  signedAt: string | null;
  fileVersionId: string | null;
  filename: string | null;
  source: StatementSource["source"] | null;
  openingBalanceSen: number | null;
  closingBalanceSen: number | null;
  hasDraft: number;
  staged: number;
  provisional: number;
};

type StoredLine = Omit<ReviewRow, "warnings" | "reasons" | "decision"> & {
  reasons: string;
  decisionAction: ReviewDecision["action"] | null;
  decisionNote: string | null;
  decisionBasis: string | null;
  decisionReference: string | null;
  decidedAt: string | null;
};

type StoredWarning = ReviewRow["warnings"][number] & { lineId: string };
type StoredJob = Omit<CheckProgress["items"][number], "error"> & { error: string | null };
type Confidence = Record<keyof Omit<ProofReading, "type" | "readability">, number>;
type StoredFile = Pick<ReviewFile, "fileVersionId" | "slotId" | "kind" | "filename" | "contentType" | "sizeBytes" | "storage" | "reason"> & {
  current: number;
  version: number;
  predecessorId: string | null;
  type: ProofReading["type"] | null;
  readability: ProofReading["readability"] | null;
  date: string | null;
  totalSen: number | null;
  party: string | null;
  documentNumber: string | null;
  approvalSignature: number | null;
  confidence: string | null;
  usableForMatching: number | null;
};

function scopeValues(scope: StoredReviewScope) {
  return [scope.ownerId, scope.companyId, scope.period] as const;
}

function prepareMonth(db: D1Database, scope: StoredReviewScope) {
  return db.prepare(`
    SELECT c.company_id AS companyId, c.name, coalesce(m.revision, 0) AS revision,
      m.signed_at AS signedAt, m.statement_file_version_id AS fileVersionId, f.filename,
      m.statement_source AS source, m.opening_balance_sen AS openingBalanceSen,
      m.closing_balance_sen AS closingBalanceSen,
      EXISTS (
        SELECT 1 FROM review_drafts AS d
        WHERE d.owner_id = ?1 AND d.company_id = ?2 AND d.period = ?3
          AND d.generation = m.statement_generation
      ) AS hasDraft,
      EXISTS (
        SELECT 1 FROM review_upload_operations AS o
        WHERE o.owner_id = ?1 AND o.company_id = ?2 AND o.period = ?3
          AND o.expected_generation IS m.statement_generation AND ${activeStaging}
      ) AS staged,
      EXISTS (
        SELECT 1 FROM review_bank_lines AS b
        WHERE b.owner_id = ?1 AND b.company_id = ?2 AND b.period = ?3
          AND b.generation = m.statement_generation AND b.proof_state = 'provisional'
      ) AS provisional
    FROM companies AS c
    LEFT JOIN review_months AS m ON m.owner_id = c.owner_id AND m.company_id = c.company_id AND m.period = ?3
    LEFT JOIN review_file_versions AS f
      ON f.owner_id = m.owner_id AND f.company_id = m.company_id AND f.period = m.period
      AND f.file_version_id = m.statement_file_version_id AND f.storage = 'available' AND f.current = 1
    WHERE c.owner_id = ?1 AND c.company_id = ?2
  `).bind(...scopeValues(scope));
}

export function prepareLines(db: D1Database, scope: StoredReviewScope, lineId?: string) {
  return db.prepare(`
    SELECT b.line_id AS id, b.ordinal, b.date, b.description, b.reference,
      b.money_out_sen AS moneyOutSen, b.money_in_sen AS moneyInSen, b.balance_sen AS balanceSen,
      b.money_in_sen - b.money_out_sen AS amountSen, b.party_key AS party, b.category,
      b.proof_state AS proofState, b.review_category AS reviewCategory, b.proof_reasons AS reasons, b.note,
      d.action AS decisionAction, coalesce(d.note, d.assumption) AS decisionNote,
      d.basis_fingerprint AS decisionBasis, d.verification_reference AS decisionReference, d.decided_at AS decidedAt
    FROM review_months AS m
    JOIN review_bank_lines AS b
      ON b.owner_id = m.owner_id AND b.company_id = m.company_id AND b.period = m.period
      AND b.generation = m.statement_generation
    LEFT JOIN review_decisions AS d
      ON d.owner_id = b.owner_id AND d.company_id = b.company_id AND d.period = b.period
      AND d.generation = b.generation AND d.line_id = b.line_id AND d.superseded_at IS NULL
    WHERE m.owner_id = ? AND m.company_id = ? AND m.period = ? ${lineId === undefined ? "" : "AND b.line_id = ?"}
    ORDER BY b.ordinal
  `).bind(...scopeValues(scope), ...(lineId === undefined ? [] : [lineId]));
}

export function prepareWarnings(db: D1Database, scope: StoredReviewScope, lineId?: string) {
  return db.prepare(`
    SELECT w.line_id AS lineId, w.code, w.reason
    FROM review_months AS m
    JOIN review_warnings AS w
      ON w.owner_id = m.owner_id AND w.company_id = m.company_id AND w.period = m.period
      AND w.generation = m.statement_generation
    WHERE m.owner_id = ? AND m.company_id = ? AND m.period = ? ${lineId === undefined ? "" : "AND w.line_id = ?"}
    ORDER BY w.code
  `).bind(...scopeValues(scope), ...(lineId === undefined ? [] : [lineId]));
}

function prepareFiles(db: D1Database, scope: StoredReviewScope) {
  return db.prepare(`
    SELECT f.file_version_id AS fileVersionId, f.slot_id AS slotId, f.kind, f.filename,
      f.content_type AS contentType, f.size_bytes AS sizeBytes, f.storage, f.current, f.version,
      f.predecessor_id AS predecessorId, r.type, r.readability, r.date, r.total_sen AS totalSen,
      r.party, r.document_number AS documentNumber, r.approval_signature AS approvalSignature,
      r.confidence, r.usable_for_matching AS usableForMatching, r.reason
    FROM review_file_versions AS f
    LEFT JOIN review_proof_readings AS r ON r.owner_id = f.owner_id AND r.company_id = f.company_id
      AND r.period = f.period AND r.file_version_id = f.file_version_id AND f.current = 1
      AND r.reading_revision = (
        SELECT max(p.reading_revision) FROM review_proof_readings AS p
        WHERE p.owner_id = f.owner_id AND p.company_id = f.company_id AND p.period = f.period
          AND p.file_version_id = f.file_version_id
      )
    WHERE f.owner_id = ? AND f.company_id = ? AND f.period = ? AND f.storage = 'available'
    ORDER BY f.kind DESC, f.created_at, f.file_version_id
  `).bind(...scopeValues(scope));
}

function prepareJobs(db: D1Database, scope: StoredReviewScope) {
  return db.prepare(`
    WITH visible_jobs AS (
      SELECT j.job_id AS jobId, j.kind, j.file_version_id AS fileVersionId, f.filename,
        CASE WHEN j.status = 'running' AND j.lease_expires_at <= ${now}
          THEN 'queued' ELSE j.status END AS status,
        CASE WHEN j.status = 'failed' THEN j.last_error END AS error,
        row_number() OVER (
          PARTITION BY j.kind, j.file_version_id ORDER BY j.input_revision DESC, j.updated_at DESC, j.job_id
        ) AS recency
      FROM review_check_jobs AS j
      JOIN review_months AS m ON m.owner_id = j.owner_id AND m.company_id = j.company_id AND m.period = j.period
      LEFT JOIN review_file_versions AS f
        ON f.owner_id = j.owner_id AND f.company_id = j.company_id AND f.period = j.period
        AND f.file_version_id = j.file_version_id
      WHERE j.owner_id = ? AND j.company_id = ? AND j.period = ? AND (
        (${currentReviewJobInput})
        OR (j.status = 'failed' AND j.kind = 'parse' AND j.input_generation IS m.statement_generation
          AND EXISTS (
            SELECT 1 FROM review_upload_operations AS o
            WHERE o.owner_id = j.owner_id AND o.company_id = j.company_id AND o.period = j.period
              AND o.staged_object_id = j.file_version_id AND o.kind = 'statement' AND o.state = 'failed'
          ))
        OR (j.status = 'completed' AND (
          (j.kind = 'extract' AND f.current = 1 AND f.storage = 'available')
          OR (j.kind = 'parse' AND j.file_version_id = m.statement_file_version_id)
          OR (j.kind = 'parse' AND j.input_generation IS m.statement_generation AND EXISTS (
            SELECT 1 FROM review_upload_operations AS o
            WHERE o.owner_id = j.owner_id AND o.company_id = j.company_id AND o.period = j.period
              AND o.staged_object_id = j.file_version_id AND ${activeStaging}
          ))
          OR (j.kind = 'recompute' AND j.input_generation = m.statement_generation)
        ))
      )
    )
    SELECT jobId, kind, fileVersionId, filename, status, error
    FROM visible_jobs WHERE recency = 1 ORDER BY kind, filename, jobId
  `).bind(...scopeValues(scope));
}

function parseError(json: string | null): ReviewError | null {
  if (!json) return null;
  const { code, message, row, field, lineId, retry } = JSON.parse(json) as ReviewError;
  return { code, message, row, field, lineId, retry };
}

function progress(month: MonthSummary, jobs: StoredJob[]): CheckProgress {
  const items = jobs.map(({ error, ...job }) => ({ ...job, error: parseError(error) }));
  const running = items.filter(({ status }) => status === "running");
  const currentFilenames = [...new Set(running.flatMap(({ filename }) => filename === null ? [] : [filename]))];
  const pending = running.length + items.filter(({ status }) => status === "queued").length;
  return {
    revision: month.revision,
    pending,
    completed: items.filter(({ status }) => status === "completed").length,
    failed: items.filter(({ status }) => status === "failed").length,
    total: items.length,
    currentFilenames,
    provisional: month.provisional === 1 || items.some(({ kind, status }) => kind === "recompute" && status !== "completed"),
    items,
  };
}

export function decodeLines(lines: StoredLine[], warnings: StoredWarning[]): ReviewRow[] {
  const byLine = new Map<string, ReviewRow["warnings"]>();
  for (const { lineId, code, reason } of warnings) {
    const entries = byLine.get(lineId) ?? [];
    entries.push({ code, reason });
    byLine.set(lineId, entries);
  }
  return lines.map(({ reasons, decisionAction, decisionNote, decisionBasis, decisionReference, decidedAt, ...line }) => ({
    ...line,
    reasons: JSON.parse(reasons) as string[],
    warnings: byLine.get(line.id) ?? [],
    decision: decisionAction && decisionBasis !== null && decidedAt !== null ? {
      action: decisionAction, note: decisionNote, basisFingerprint: decisionBasis,
      verificationReference: decisionReference, decidedAt,
    } : null,
  }));
}

export function proofReading(file: Pick<StoredFile,
  "type" | "readability" | "confidence" | "date" | "totalSen" | "party" | "documentNumber" | "approvalSignature"
>): ProofReading | null {
  if (!file.type || !file.readability || !file.confidence) return null;
  const confidence = JSON.parse(file.confidence) as Confidence;
  return {
    type: file.type, readability: file.readability,
    date: { value: file.date, confidence: confidence.date },
    totalSen: { value: file.totalSen, confidence: confidence.totalSen },
    party: { value: file.party, confidence: confidence.party },
    documentNumber: { value: file.documentNumber, confidence: confidence.documentNumber },
    approvalSignature: { value: file.approvalSignature === null ? null : file.approvalSignature === 1,
      confidence: confidence.approvalSignature },
  };
}

function decodeFiles(files: StoredFile[], checks: CheckProgress): ReviewFile[] {
  const available = new Map(files.map((file) => [file.fileVersionId, file]));
  const jobs = new Map(checks.items.map((job) => [job.fileVersionId, job]));
  return files.filter((file) => file.current === 1).map((file) => {
    const previousVersionIds: string[] = [];
    let current = file;
    while (current.predecessorId) {
      const previous = available.get(current.predecessorId);
      if (!previous || previous.version >= current.version) break;
      previousVersionIds.push(previous.fileVersionId);
      current = previous;
    }
    const { fileVersionId, slotId, kind, filename, contentType, sizeBytes, storage, usableForMatching, reason } = file;
    const job = jobs.get(fileVersionId);
    const reading = proofReading(file);
    return {
      fileVersionId, slotId, kind, filename, contentType, sizeBytes, storage, previousVersionIds, reading,
      check: job?.status ?? (kind === "statement" || reading ? "completed" : null),
      usableForMatching: usableForMatching === 1 && (!job || job.status === "completed"),
      reason: job?.error?.message ?? reason,
    };
  });
}

export function summarizeReviewRows(rows: readonly ReviewRow[]): ReviewSummary {
  const counts = { needsAttention: 0, matched: 0, missingProof: 0, flagged: 0, assumed: 0 };
  for (const row of rows) {
    if (row.reviewCategory !== null) counts.needsAttention++;
    if (row.proofState === "matched") counts.matched++;
    if (row.reviewCategory === "missing_proof") counts.missingProof++;
    if (row.reviewCategory === "flagged") counts.flagged++;
    if (row.decision?.action === "assume") counts.assumed++;
  }
  const total = rows.length;
  const clear = total - counts.needsAttention;
  return { total, clear, percentComplete: total ? Math.round(100 * clear / total) : 0, ...counts };
}

function actions(month: MonthSummary, scope: ReviewScope, checks: CheckProgress, summary: ReviewSummary): ReviewActions {
  const unlocked = month.signedAt === null;
  const hasStatement = month.fileVersionId !== null && summary.total > 0;
  const outstanding = checks.pending > 0 || checks.failed > 0 || checks.provisional || month.staged === 1;
  const signOffBlockedBy = !unlocked ? "MONTH_LOCKED"
    : outstanding ? "CHECKS_PENDING"
      : !hasStatement ? "EMPTY_STATEMENT"
        : summary.needsAttention > 0 ? "OPEN_LINES" : null;
  return {
    upload: unlocked,
    loadSample: unlocked && scope.companyId === "primary" && scope.period === "2026-11",
    editLines: unlocked && hasStatement && !checks.provisional,
    editDraft: unlocked && hasStatement && !checks.provisional,
    signOff: signOffBlockedBy === null,
    signOffBlockedBy,
    export: hasStatement,
  };
}

function statementSource(month: MonthSummary): StatementSource | null {
  const { fileVersionId, filename, source, openingBalanceSen, closingBalanceSen } = month;
  if (fileVersionId === null) return null;
  if (filename === null || source === null || openingBalanceSen === null || closingBalanceSen === null) {
    throw new Error("The current statement projection is incomplete.");
  }
  return { fileVersionId, filename, source, openingBalanceSen, closingBalanceSen };
}

export async function readReviewCheckProgress(db: D1Database, scope: StoredReviewScope): Promise<CheckProgress> {
  const [monthResult, jobResult] = await db.batch([prepareMonth(db, scope), prepareJobs(db, scope)]);
  const month = monthResult.results[0] as MonthSummary | undefined;
  if (!month) throw new Error("The review company is unavailable.");
  return progress(month, jobResult.results as StoredJob[]);
}

export async function readReviewSnapshot(db: D1Database, scope: StoredReviewScope): Promise<ReviewSnapshot | null> {
  const [monthResult, lineResult, warningResult, fileResult, jobResult] = await db.batch([
    prepareMonth(db, scope), prepareLines(db, scope), prepareWarnings(db, scope), prepareFiles(db, scope), prepareJobs(db, scope),
  ]);
  const month = monthResult.results[0] as MonthSummary | undefined;
  if (!month) return null;
  const rows = decodeLines(lineResult.results as StoredLine[], warningResult.results as StoredWarning[]);
  const checks = progress(month, jobResult.results as StoredJob[]);
  const summary = summarizeReviewRows(rows);
  return {
    companyId: scope.companyId, period: scope.period,
    company: { id: month.companyId, name: month.name },
    revision: month.revision, statement: statementSource(month), summary,
    rows, files: decodeFiles(fileResult.results as StoredFile[], checks), checks,
    draftAvailable: month.hasDraft === 1, signedAt: month.signedAt,
    allowedActions: actions(month, scope, checks, summary),
  };
}

export async function selectReviewPeriod(db: D1Database, scope: StoredReviewScope): Promise<WorkspaceData | null> {
  const change = db.prepare(`
    UPDATE workspace_selections SET period = ?3
    WHERE owner_id = ?1 AND company_id = ?2
    RETURNING period
  `).bind(...scopeValues(scope));
  const [changed, snapshot] = await db.batch([change, prepareWorkspaceSnapshot(db, scope.ownerId)]);
  return changed.results.length ? decodeWorkspaceSnapshot(snapshot) : null;
}
