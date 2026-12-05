import type {
  Allocation, CheckResult, ConfidentField, MatchInput, MatchLine, MatchProof, ProofReading, StoredReviewScope,
} from "../../review/contract";
import { classifyReview } from "./classify-lines";
import { finishReviewJob, type ReviewJobLease } from "./jobs";
import { proofEligibility } from "./proof-reader";

const scopeSql = "owner_id = ?1 AND company_id = ?2 AND period = ?3";
const scopeValues = (scope: StoredReviewScope) => [scope.ownerId, scope.companyId, scope.period] as const;

type StoredLine = Omit<MatchLine, "manualAllocations"> & { manual: string | null; decisionBasis: string | null };
type ReadingValues = { [Key in keyof ProofReading]: ProofReading[Key] extends ConfidentField<infer Value>
  ? Value | null : ProofReading[Key] };
type StoredProof = ReadingValues & { fileVersionId: string; digest: string; confidence: string };
type Confidence = Record<keyof Omit<ProofReading, "type" | "readability">, number>;

export function prepareReviewRecompute(db: D1Database, scope: StoredReviewScope, nextPublication = true) {
  return db.prepare(`
    INSERT INTO review_check_jobs (owner_id, company_id, period, job_id, kind, input_revision, input_generation)
    SELECT owner_id, company_id, period, ?4, 'recompute', revision + ?5, statement_generation
    FROM review_months WHERE ${scopeSql} AND signed_at IS NULL AND statement_generation IS NOT NULL
    ON CONFLICT DO NOTHING
  `).bind(...scopeValues(scope), crypto.randomUUID(), Number(nextPublication));
}

export async function readReviewMatchInput(
  db: D1Database, scope: StoredReviewScope, generation: string, revision: number,
): Promise<{ input: MatchInput; decisions: Map<string, string> }> {
  const args = [...scopeValues(scope), generation] as const;
  const rows = db.prepare(`
    SELECT b.line_id AS id, b.ordinal, b.date, b.description, b.reference, b.money_out_sen AS moneyOutSen,
      b.money_in_sen AS moneyInSen, b.balance_sen AS balanceSen, b.party_key AS party,
      CASE WHEN b.link_mode = 'manual' THEN (
        SELECT json_group_array(json_object('fileVersionId', a.file_version_id, 'amountSen', a.amount_sen))
        FROM review_evidence_allocations AS a
        WHERE a.owner_id = b.owner_id AND a.company_id = b.company_id AND a.period = b.period AND a.generation = b.generation
          AND a.line_id = b.line_id AND a.origin = 'manual'
      ) END AS manual,
      d.input_basis AS decisionBasis
    FROM review_bank_lines AS b
    LEFT JOIN review_decisions AS d ON d.owner_id = b.owner_id AND d.company_id = b.company_id AND d.period = b.period
      AND d.generation = b.generation AND d.line_id = b.line_id AND d.superseded_at IS NULL
    WHERE b.owner_id = ?1 AND b.company_id = ?2 AND b.period = ?3 AND b.generation = ?4
    ORDER BY b.ordinal
  `).bind(...args);
  const readings = db.prepare(`
    SELECT f.file_version_id AS fileVersionId, f.digest, p.type, p.readability, p.date, p.total_sen AS totalSen,
      p.party, p.document_number AS documentNumber, p.approval_signature AS approvalSignature, p.confidence
    FROM review_file_versions AS f
    JOIN review_proof_readings AS p ON p.owner_id = f.owner_id AND p.company_id = f.company_id AND p.period = f.period
      AND p.file_version_id = f.file_version_id
      AND p.reading_revision = (SELECT max(latest.reading_revision) FROM review_proof_readings AS latest
        WHERE latest.owner_id = f.owner_id AND latest.company_id = f.company_id AND latest.period = f.period
          AND latest.file_version_id = f.file_version_id)
    WHERE f.owner_id = ?1 AND f.company_id = ?2 AND f.period = ?3 AND f.kind = 'proof'
      AND f.current = 1 AND f.storage = 'available'
      AND coalesce((SELECT j.status FROM review_check_jobs AS j WHERE j.owner_id = f.owner_id
        AND j.company_id = f.company_id AND j.period = f.period AND j.file_version_id = f.file_version_id
        AND j.input_generation IS ?4 AND j.kind = 'extract' ORDER BY j.input_revision DESC LIMIT 1), 'completed') = 'completed'
  `).bind(...args);
  const [lineResult, proofResult] = await db.batch<StoredLine | StoredProof>([rows, readings]);
  const storedLines = lineResult.results as StoredLine[];
  const decisions = new Map(storedLines.flatMap(({ id, decisionBasis }) => decisionBasis ? [[id, decisionBasis]] : []));
  const lines = storedLines.map<MatchLine>(({ manual, ...row }) => ({
    id: row.id, ordinal: row.ordinal, date: row.date, description: row.description, reference: row.reference,
    moneyOutSen: row.moneyOutSen, moneyInSen: row.moneyInSen, balanceSen: row.balanceSen, party: row.party,
    manualAllocations: manual === null ? null : JSON.parse(manual),
  }));
  const currentProofs = (proofResult.results as StoredProof[]).map<MatchProof>((row) => {
    const conf = JSON.parse(row.confidence) as Confidence;
    const reading: ProofReading = {
      type: row.type, readability: row.readability, date: { value: row.date, confidence: conf.date },
      totalSen: { value: row.totalSen, confidence: conf.totalSen }, party: { value: row.party, confidence: conf.party },
      documentNumber: { value: row.documentNumber, confidence: conf.documentNumber },
      approvalSignature: { value: row.approvalSignature === null ? null : Boolean(row.approvalSignature), confidence: conf.approvalSignature },
    };
    return { fileVersionId: row.fileVersionId, digest: row.digest, reading, ...proofEligibility(reading) };
  });
  return { input: { scope, revision, statementGeneration: generation, lines, currentProofs }, decisions };
}

type Basis = ReturnType<typeof classifyReview>["lines"][number]["basis"];

function basisUnchanged(previous: string, current: Basis) {
  const prior = JSON.parse(previous) as Partial<Basis>;
  const orderAllocations = (items: Allocation[]) => [...items]
    .sort((a, b) => a.fileVersionId.localeCompare(b.fileVersionId, "en"))
    .map(({ fileVersionId, amountSen, origin }) => [fileVersionId, amountSen, origin]);
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  return prior.proofState === current.proofState
    && (prior.reviewCategory === undefined || prior.reviewCategory === current.reviewCategory)
    && same(orderAllocations(prior.allocations ?? []), orderAllocations(current.allocations))
    && same([...(prior.fileVersionIds ?? [])].sort(), current.fileVersionIds)
    && same([...(prior.warningCodes ?? [])].sort(), current.warningCodes)
    && (prior.warningReasons === undefined || same([...prior.warningReasons].sort(), current.warningReasons));
}

export async function runReviewRecompute(
  db: D1Database, scope: StoredReviewScope, lease: ReviewJobLease,
): Promise<CheckResult> {
  const { inputGeneration: generation, inputRevision: revision } = lease;
  if (lease.kind !== "recompute" || !generation) return { published: false };
  try {
    const { input, decisions } = await readReviewMatchInput(db, scope, generation, revision);
    const evaluated = classifyReview(input);
    const lines = evaluated.lines.map((line) => {
      const prior = decisions.get(line.lineId);
      const reopen = Boolean(line.reviewCategory && prior && !basisUnchanged(prior, line.basis));
      return { ...line, reopen, reviewCategory: prior && !reopen ? null : line.reviewCategory };
    });
    const excluded = new Map(evaluated.proofExclusions.map(({ fileVersionId, reason }) => [fileVersionId, reason]));
    const files = input.currentProofs.map(({ fileVersionId, reason, usableForMatching }) => ({
      fileVersionId, reason: excluded.get(fileVersionId) ?? reason,
      eligible: usableForMatching && !excluded.has(fileVersionId),
    }));
    const args = [...scopeValues(scope), generation] as const;
    const jsonLines = JSON.stringify(lines);
    const statements = [
      db.prepare(`
        DELETE FROM review_evidence_allocations WHERE ${scopeSql} AND generation = ?4
      `).bind(...args),
      db.prepare(`
        INSERT INTO review_evidence_allocations
          (owner_id, company_id, period, generation, line_id, file_version_id, amount_sen, origin)
        SELECT ?1, ?2, ?3, ?4, line.value->>'$.lineId', link.value->>'$.fileVersionId',
          link.value->>'$.amountSen', link.value->>'$.origin'
        FROM json_each(?5) AS line, json_each(line.value, '$.allocations') AS link
      `).bind(...args, jsonLines),
      db.prepare(`DELETE FROM review_evidence_candidates WHERE ${scopeSql} AND generation = ?4`).bind(...args),
      db.prepare(`
        INSERT INTO review_evidence_candidates (owner_id, company_id, period, generation, line_id, file_version_id, reason)
        SELECT ?1, ?2, ?3, ?4, line.value->>'$.lineId', link.value->>'$.fileVersionId', link.value->>'$.reason'
        FROM json_each(?5) AS line, json_each(line.value, '$.candidates') AS link
      `).bind(...args, jsonLines),
      db.prepare(`DELETE FROM review_warnings WHERE ${scopeSql} AND generation = ?4`).bind(...args),
      db.prepare(`
        INSERT INTO review_warnings (owner_id, company_id, period, generation, line_id, code, reason, input_basis)
        SELECT ?1, ?2, ?3, ?4, line.value->>'$.lineId', warning.value->>'$.code', warning.value->>'$.reason',
          line.value->'$.basis'
        FROM json_each(?5) AS line, json_each(line.value, '$.warnings') AS warning
      `).bind(...args, jsonLines),
      db.prepare(`
        UPDATE review_bank_lines AS b SET proof_state = line.value->>'$.proofState',
          proof_reasons = line.value->'$.reasons', review_category = line.value->>'$.reviewCategory'
        FROM json_each(?5) AS line
        WHERE b.owner_id = ?1 AND b.company_id = ?2 AND b.period = ?3 AND b.generation = ?4 AND b.line_id = line.value->>'$.lineId'
      `).bind(...args, jsonLines),
      db.prepare(`
        UPDATE review_decisions SET superseded_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE ${scopeSql} AND generation = ?4 AND superseded_at IS NULL
          AND line_id IN (SELECT value->>'$.lineId' FROM json_each(?5) WHERE value->>'$.reopen' = 1)
      `).bind(...args, jsonLines),
      db.prepare(`
        UPDATE review_proof_readings AS p SET usable_for_matching = file.value->>'$.eligible', reason = file.value->>'$.reason'
        FROM json_each(?4) AS file
        WHERE p.owner_id = ?1 AND p.company_id = ?2 AND p.period = ?3 AND p.file_version_id = file.value->>'$.fileVersionId'
          AND p.reading_revision = (SELECT max(latest.reading_revision) FROM review_proof_readings AS latest
            WHERE latest.owner_id = p.owner_id AND latest.company_id = p.company_id AND latest.period = p.period
              AND latest.file_version_id = p.file_version_id)
      `).bind(...scopeValues(scope), JSON.stringify(files)),
    ];
    const published = await finishReviewJob(db, scope, lease, { outcome: "completed", statements });
    return published.ok ? { published: true, revision: published.data.revision } : { published: false };
  } catch {
    const published = await finishReviewJob(db, scope, lease, { outcome: "failed",
      error: { code: "SERVICE_UNAVAILABLE", message: "Evidence matching could not finish. Try the check again.", retry: true } });
    return published.ok ? { published: true, revision: published.data.revision } : { published: false };
  }
}
