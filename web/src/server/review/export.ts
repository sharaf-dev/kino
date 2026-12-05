import type { ProofState, ProofType, QueueCategory, ReviewDecision, ReviewResult, StoredReviewScope } from "../../review/contract";
import { reviewFailure } from "./guard";

const headings = [
  "Date", "Description", "Reference", "Money out (RM)", "Money in (RM)", "Category",
  "Document type", "Document number", "Status", "Flags", "Notes and assumptions",
];

const proofLabels: Record<ProofType, string> = {
  sales_invoice: "Sales invoice", delivery_order: "Delivery order", supplier_invoice: "Supplier invoice",
  receipt: "Receipt", bill: "Bill", payment_voucher: "Payment voucher", quotation: "Quotation", other: "Other",
};

const labels: Record<string, string> = {
  possible_duplicate: "Possible duplicate", amount_mismatch: "Amount mismatch",
  unsigned_voucher: "Unsigned voucher", unusually_large: "Unusually large",
};

type ExportRow = {
  date: string; description: string; reference: string; moneyOutSen: number; moneyInSen: number;
  category: string; proofState: ProofState; reviewCategory: QueueCategory | null;
  note: string | null; reasons: string; signedAt: string | null;
  action: ReviewDecision["action"] | null; decisionNote: string | null;
};
type ExportProof = { type: ProofType | null; number: string | null };
type ExportWarning = { code: string; reason: string };

function safeCell(input: string, trusted = false): string {
  const value = !trusted && (/^[\t\r\n]/.test(input) || /^\s*[=+\-@]/u.test(input))
    ? "'" + input : input;
  return /[",\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
}

function ringgit(sen: number): string {
  const minor = Math.abs(sen) % 100;
  const major = Math.trunc(Math.abs(sen) / 100);
  return `${sen < 0 ? "-" : ""}${major}.${String(minor).padStart(2, "0")}`;
}

function reviewStatus(row: ExportRow): string {
  if (row.action === "assume") return "assumed";
  if (row.signedAt) return row.action || row.proofState !== "matched" ? "resolved" : "matched";
  if (row.action === "dismiss") return "dismissed";
  if (row.action === "resolve") return "resolved";
  if (row.reviewCategory === "flagged") return "flagged";
  if (row.reviewCategory === "payment_purpose") return "payment purpose";
  return row.proofState.replaceAll("_", " ");
}

function groupByLine<Item extends { lineId: string }>(items: Item[]) {
  const result = new Map<string, Item[]>();
  for (const item of items) {
    const group = result.get(item.lineId) ?? [];
    group.push(item);
    result.set(item.lineId, group);
  }
  return result;
}

const active = `
  FROM review_months AS m JOIN review_bank_lines AS b
    ON b.owner_id = m.owner_id AND b.company_id = m.company_id AND b.period = m.period
    AND b.generation = m.statement_generation
`;
const scopeWhere = "WHERE m.owner_id = ? AND m.company_id = ? AND m.period = ?";

export async function exportReviewCsv(db: D1Database, scope: StoredReviewScope): Promise<ReviewResult<Response>> {
  const args = [scope.ownerId, scope.companyId, scope.period] as const;
  const detail = db.prepare(`
    SELECT b.line_id AS lineId, b.date, b.description, b.reference, b.money_out_sen AS moneyOutSen,
      b.money_in_sen AS moneyInSen, b.category, b.proof_state AS proofState, b.review_category AS reviewCategory,
      b.note, b.proof_reasons AS reasons, m.signed_at AS signedAt, d.action, coalesce(d.note, d.assumption) AS decisionNote
    ${active}
    LEFT JOIN review_decisions AS d ON d.owner_id = b.owner_id AND d.company_id = b.company_id
      AND d.period = b.period AND d.generation = b.generation AND d.line_id = b.line_id AND d.superseded_at IS NULL
    ${scopeWhere} ORDER BY b.ordinal
  `).bind(...args);
  const proof = db.prepare(`
    SELECT b.line_id AS lineId, p.type, p.document_number AS number
    ${active}
    JOIN review_evidence_allocations AS a ON a.owner_id = b.owner_id AND a.company_id = b.company_id
      AND a.period = b.period AND a.generation = b.generation AND a.line_id = b.line_id
    JOIN review_proof_readings AS p ON p.owner_id = a.owner_id AND p.company_id = a.company_id AND p.period = a.period
      AND p.file_version_id = a.file_version_id
      AND p.reading_revision = (SELECT max(v.reading_revision) FROM review_proof_readings AS v
        WHERE v.owner_id = p.owner_id AND v.company_id = p.company_id AND v.period = p.period
          AND v.file_version_id = p.file_version_id)
    ${scopeWhere} ORDER BY b.ordinal, a.file_version_id
  `).bind(...args);
  const warnings = db.prepare(`
    SELECT w.line_id AS lineId, w.code, w.reason ${active}
    JOIN review_warnings AS w ON w.owner_id = b.owner_id AND w.company_id = b.company_id AND w.period = b.period
      AND w.generation = b.generation AND w.line_id = b.line_id
    ${scopeWhere} ORDER BY b.ordinal, w.code
  `).bind(...args);
  type WithLine = { lineId: string };
  const [lines, proofRows, warningRows] = await db.batch<WithLine & (ExportRow | ExportProof | ExportWarning)>([detail, proof, warnings]);
  if (!lines.results.length) return reviewFailure("NOT_FOUND", "Import a statement before exporting the review.");
  const linked = groupByLine(proofRows.results as (WithLine & ExportProof)[]);
  const flagged = groupByLine(warningRows.results as (WithLine & ExportWarning)[]);
  const csvRows = (lines.results as (WithLine & ExportRow)[]).map((row) => {
    const evidence = linked.get(row.lineId) ?? [];
    const flags = flagged.get(row.lineId) ?? [];
    const types = [...new Set(evidence.flatMap(({ type }) => type ? [proofLabels[type]] : []))].join(" | ");
    const numbers = [...new Set(evidence.flatMap(({ number }) => number ? [number] : []))].join(" | ");
    const flagText = flags.map(({ code, reason }) => `${labels[code] ?? code}: ${reason}`).join(" | ");
    const reasons = JSON.parse(row.reasons) as string[];
    const notes = [...new Set([row.note, row.decisionNote, ...reasons].filter(Boolean))].join(" | ");
    return [
      row.date, row.description, row.reference, ringgit(row.moneyOutSen), ringgit(row.moneyInSen),
      row.category, types, numbers, reviewStatus(row), flagText, notes,
    ].map((cell, index) => safeCell(cell, index === 3 || index === 4)).join(",");
  });
  const csv = "\uFEFF" + [headings.join(","), ...csvRows].join("\r\n") + "\r\n";
  return { ok: true, data: new Response(csv, { headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="kino-review-${scope.period}.csv"`,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
  } }) };
}
