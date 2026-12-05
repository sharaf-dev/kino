import { accountingCategories, type EvidenceFile, type ReviewLineDetail, type ReviewRow, type StoredReviewScope } from "../../review/contract";
import { statementKind } from "./allocate";
import { fallbackEvidence, reviewEvidenceBasis } from "./classify-lines";
import { decodeLines, prepareLines, prepareWarnings, proofReading } from "./snapshot";

type Metadata = Pick<ReviewLineDetail, "revision" | "linkMode">;
type Evidence = Omit<EvidenceFile, "reading" | "usableForMatching"> & Parameters<typeof proofReading>[0] & {
  amountSen: number | null;
  origin: "auto" | "manual" | null;
  candidateReason: string | null;
  availableSen: number;
  usableForMatching: number | null;
};

function prepareEvidence(db: D1Database, scope: StoredReviewScope, lineId: string) {
  return db.prepare(`
    WITH line_evidence AS (
      SELECT a.file_version_id, a.amount_sen, a.origin, NULL AS candidate_reason
      FROM review_months AS m
      JOIN review_evidence_allocations AS a ON a.owner_id = m.owner_id AND a.company_id = m.company_id
        AND a.period = m.period AND a.generation = m.statement_generation
      WHERE m.owner_id = ?1 AND m.company_id = ?2 AND m.period = ?3 AND a.line_id = ?4
      UNION ALL
      SELECT c.file_version_id, NULL, NULL, c.reason
      FROM review_months AS m
      JOIN review_evidence_candidates AS c ON c.owner_id = m.owner_id AND c.company_id = m.company_id
        AND c.period = m.period AND c.generation = m.statement_generation
      WHERE m.owner_id = ?1 AND m.company_id = ?2 AND m.period = ?3 AND c.line_id = ?4
    )
    SELECT e.amount_sen AS amountSen, e.origin, e.candidate_reason AS candidateReason,
      f.file_version_id AS fileVersionId, f.slot_id AS slotId, f.kind, f.filename,
      f.content_type AS contentType, f.size_bytes AS sizeBytes, f.storage,
      r.type, r.readability, r.date, r.total_sen AS totalSen, r.party, r.document_number AS documentNumber,
      r.approval_signature AS approvalSignature, r.confidence, r.reason,
      CASE WHEN f.current = 1 AND coalesce(j.status, 'completed') = 'completed'
        THEN r.usable_for_matching ELSE 0 END AS usableForMatching,
      coalesce(CASE WHEN j.status = 'running'
        AND j.lease_expires_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now') THEN 'queued' ELSE j.status END,
        CASE WHEN r.type IS NOT NULL THEN 'completed' END) AS "check",
      CASE WHEN f.current = 0 THEN 0 ELSE max(0, coalesce(r.total_sen, 0) - coalesce((
        SELECT sum(a.amount_sen) FROM review_evidence_allocations AS a
        WHERE a.owner_id = ?1 AND a.company_id = ?2 AND a.period = ?3 AND a.generation = m.statement_generation
          AND a.file_version_id = f.file_version_id AND a.line_id <> ?4
      ), 0)) END AS availableSen
    FROM line_evidence AS e
    JOIN review_months AS m ON m.owner_id = ?1 AND m.company_id = ?2 AND m.period = ?3
    JOIN review_file_versions AS f ON f.owner_id = m.owner_id AND f.company_id = m.company_id AND f.period = m.period
      AND f.file_version_id = e.file_version_id AND f.kind = 'proof' AND f.storage = 'available'
    LEFT JOIN review_proof_readings AS r ON r.owner_id = f.owner_id AND r.company_id = f.company_id
      AND r.period = f.period AND r.file_version_id = f.file_version_id
      AND r.reading_revision = (SELECT max(latest.reading_revision) FROM review_proof_readings AS latest
        WHERE latest.owner_id = f.owner_id AND latest.company_id = f.company_id AND latest.period = f.period
          AND latest.file_version_id = f.file_version_id)
    LEFT JOIN review_check_jobs AS j ON j.owner_id = f.owner_id AND j.company_id = f.company_id AND j.period = f.period
      AND j.job_id = (SELECT latest.job_id FROM review_check_jobs AS latest
        WHERE latest.owner_id = f.owner_id AND latest.company_id = f.company_id AND latest.period = f.period
          AND latest.kind = 'extract' AND latest.file_version_id = f.file_version_id
          AND latest.input_generation IS m.statement_generation
        ORDER BY latest.input_revision DESC LIMIT 1)
    ORDER BY e.origin IS NULL, f.filename, f.file_version_id
  `).bind(scope.ownerId, scope.companyId, scope.period, lineId);
}

function categoryForBasis(row: ReviewRow) {
  if (row.reviewCategory) return row.reviewCategory;
  if (row.proofState === "missing_proof" || row.proofState === "partly_matched") return "missing_proof";
  if (row.proofState === "matched" && row.warnings.length) return "flagged";
  if (statementKind(row) === "atm") return "payment_purpose";
  return null;
}

export async function readReviewLineDetail(
  db: D1Database, scope: StoredReviewScope, lineId: string,
): Promise<ReviewLineDetail | null> {
  const [metadata, lines, warnings, evidence] = await db.batch([
    db.prepare(`
      SELECT m.revision, b.link_mode AS linkMode FROM review_months AS m
      JOIN review_bank_lines AS b ON b.owner_id = m.owner_id AND b.company_id = m.company_id AND b.period = m.period
        AND b.generation = m.statement_generation
      WHERE m.owner_id = ? AND m.company_id = ? AND m.period = ? AND b.line_id = ?
    `).bind(scope.ownerId, scope.companyId, scope.period, lineId),
    prepareLines(db, scope, lineId),
    prepareWarnings(db, scope, lineId),
    prepareEvidence(db, scope, lineId),
  ]);
  const info = metadata.results[0] as Metadata | undefined;
  if (!info) return null;
  const [row] = decodeLines(
    lines.results as Parameters<typeof decodeLines>[0], warnings.results as Parameters<typeof decodeLines>[1],
  );
  if (!row) return null;
  const linked: ReviewLineDetail["linked"] = [];
  const candidates: ReviewLineDetail["candidates"] = [];
  for (const item of evidence.results as Evidence[]) {
    const { fileVersionId, slotId, kind, filename, contentType, sizeBytes, storage, check, usableForMatching, reason,
      amountSen, origin, candidateReason, availableSen } = item;
    const file: EvidenceFile = { fileVersionId, slotId, kind, filename, contentType, sizeBytes, storage,
      check, usableForMatching: usableForMatching === 1, reason, reading: proofReading(item) };
    if (amountSen !== null && origin !== null) linked.push({ fileVersionId, availableSen, amountSen, origin, file });
    if (candidateReason !== null) candidates.push({ fileVersionId, availableSen, reason: candidateReason, file });
  }
  const category = categoryForBasis(row);
  const decisionBasis = row.proofState === "provisional" ? "provisional" : JSON.stringify(reviewEvidenceBasis({
    lineId, allocations: linked.map(({ fileVersionId, amountSen, origin }) => ({ fileVersionId, amountSen, origin })),
    candidates, proofState: row.proofState, reasons: row.reasons,
  }, row.warnings, category));
  return { ...info, row, linked, candidates, fallbackChoices: fallbackEvidence(category), decisionBasis, categoryChoices: accountingCategories };
}
