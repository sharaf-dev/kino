import type { ReviewResult, ReviewSnapshot, SampleRequest, StoredReviewScope } from "../../review/contract";
import { operationFingerprint, publishReviewMutation, readReviewMonth, readReviewOperation, reviewFailure } from "./guard";
import { readSampleOriginal, sampleDataset, sampleVersion, type SampleOriginal } from "./sample-fixture";
import { readReviewSnapshot } from "./snapshot";

const whereScope = "owner_id = ?1 AND company_id = ?2 AND period = ?3";
const scopeArgs = (scope: StoredReviewScope) => [scope.ownerId, scope.companyId, scope.period] as const;
const missing = "The November sample is available for the primary company in November 2026.";
const confirmation = "Confirm replacement of the current month's statement, proof and review work.";
const changed = "The review changed. Refresh before loading the sample.";
const unavailable = () => reviewFailure("SERVICE_UNAVAILABLE", "The November sample could not be loaded. Try again.", { retry: true });
const keyConflict = () => reviewFailure("IDEMPOTENCY_CONFLICT", "This sample operation key is already in use.");
const objectKey = (fileVersionId: string) => `review-originals/${fileVersionId}`;

const occupied = `EXISTS (
  SELECT 1 FROM review_months WHERE ${whereScope} AND statement_generation IS NOT NULL
) OR EXISTS (
  SELECT 1 FROM review_file_versions WHERE ${whereScope} AND current = 1
) OR EXISTS (
  SELECT 1 FROM review_upload_operations WHERE ${whereScope}
    AND kind IN ('statement', 'proof') AND state IN ('reserved', 'staged', 'validating', 'awaiting_confirmation')
    AND (expires_at IS NULL OR expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
)`;

type StagedOriginal = { fileVersionId: string; original: SampleOriginal; key: string };

function fileRecord(fileVersionId: string, original: SampleOriginal): StagedOriginal {
  return { fileVersionId, original, key: objectKey(fileVersionId) };
}

async function stageOriginals(bucket: R2Bucket, files: StagedOriginal[], staged: Set<string>) {
  for (let offset = 0; offset < files.length; offset += 5) {
    const batch = files.slice(offset, offset + 5);
    const saved = await Promise.allSettled(batch.map(async ({ original, key }) => {
      const bytes = await readSampleOriginal(original);
      staged.add(key);
      const result = await bucket.put(key, bytes, {
        onlyIf: { etagDoesNotMatch: "*" },
        httpMetadata: { contentType: original.mime },
        sha256: original.sha256,
      });
      if (!result) staged.delete(key);
      if (!result || result.size !== original.bytes || result.httpMetadata?.contentType !== original.mime) {
        throw new Error("A sample original could not be stored.");
      }
    }));
    if (saved.some((result) => result.status === "rejected")) throw new Error("Sample file staging failed.");
  }
}

async function discardStaged(bucket: R2Bucket, staged: Set<string>) {
  if (staged.size) await bucket.delete([...staged]).catch(() => undefined);
}

function prepareSampleFiles(
  db: D1Database, scope: StoredReviewScope, statement: StagedOriginal, proofs: StagedOriginal[],
) {
  const selected = scopeArgs(scope);
  const { fileVersionId, original, key } = statement;
  return [
    db.prepare(`
      UPDATE review_file_versions SET current = 0 WHERE ${whereScope} AND current = 1
    `).bind(...selected),
    db.prepare(`
      INSERT INTO review_file_versions
        (owner_id, company_id, period, file_version_id, kind, slot_id, version, filename, content_type,
         size_bytes, digest, object_key, storage, predecessor_id, current)
      SELECT ?1, ?2, ?3, ?4, 'statement', coalesce(f.slot_id, ?4),
        1 + coalesce((SELECT max(prev.version) FROM review_file_versions AS prev
          WHERE prev.owner_id = ?1 AND prev.company_id = ?2 AND prev.period = ?3 AND prev.slot_id = f.slot_id), 0),
        ?5, ?6, ?7, ?8, ?9, 'available', f.file_version_id, 1
      FROM review_months AS m LEFT JOIN review_file_versions AS f
        ON f.owner_id = m.owner_id AND f.company_id = m.company_id AND f.period = m.period
        AND f.file_version_id = m.statement_file_version_id
      WHERE m.owner_id = ?1 AND m.company_id = ?2 AND m.period = ?3
    `).bind(...selected, fileVersionId, original.filename, original.mime, original.bytes, original.sha256, key),
    db.prepare(`
      INSERT INTO review_file_versions
        (owner_id, company_id, period, file_version_id, kind, slot_id, version, filename, content_type,
         size_bytes, digest, object_key, storage, current)
      SELECT ?1, ?2, ?3, value->>'fileVersionId', 'proof', value->>'fileVersionId', 1,
        value->>'$.original.filename', value->>'$.original.mime', value->>'$.original.bytes',
        value->>'$.original.sha256', value->>'key', 'available', 1
      FROM json_each(?4)
    `).bind(...selected, JSON.stringify(proofs)),
    db.prepare(`
      INSERT INTO review_statement_generations (owner_id, company_id, period, generation, file_version_id)
      VALUES (?1, ?2, ?3, ?4, ?4)
    `).bind(...selected, fileVersionId),
  ];
}

function prepareSampleReadings(db: D1Database, scope: StoredReviewScope, ids: Map<string, string>) {
  const readings = sampleDataset.proofs.map(({ id, reading, eligibility }) => ({
    fileVersionId: ids.get(id),
    type: reading.type,
    readability: reading.readability,
    date: reading.date.value,
    totalSen: reading.totalSen.value,
    party: reading.party.value,
    documentNumber: reading.documentNumber.value,
    approvalSignature: reading.approvalSignature.value,
    confidence: {
      date: reading.date.confidence,
      totalSen: reading.totalSen.confidence,
      party: reading.party.confidence,
      documentNumber: reading.documentNumber.confidence,
      approvalSignature: reading.approvalSignature.confidence,
    },
    usableForMatching: eligibility.status === "eligible",
    reason: eligibility.reason,
  }));
  return db.prepare(`
    INSERT INTO review_proof_readings
      (owner_id, company_id, period, file_version_id, reading_revision, type, readability, date, total_sen,
       party, document_number, approval_signature, confidence, usable_for_matching, reason,
       model_version, prompt_version, schema_version)
    SELECT ?1, ?2, ?3, value->>'fileVersionId',
      (SELECT revision + 1 FROM review_months WHERE ${whereScope}),
      value->>'type', value->>'readability', value->>'date', value->>'totalSen',
      value->>'party', value->>'documentNumber', value->>'approvalSignature', value->'confidence',
      value->>'usableForMatching', value->>'reason', 'preprocessed', ?5, ?6
    FROM json_each(?4)
  `).bind(...scopeArgs(scope), JSON.stringify(readings), sampleDataset.id, String(sampleVersion));
}

async function prepareSampleLines(db: D1Database, scope: StoredReviewScope, generation: string, ids: Map<string, string>) {
  function fileId(id: string) {
    const resolved = ids.get(id);
    if (!resolved) throw new Error("A sample line refers to an unknown original.");
    return resolved;
  }
  const lines = await Promise.all(sampleDataset.lines.map(async (line) => {
    const allocations = line.allocations.map((link) => ({ ...link, fileVersionId: fileId(link.fileVersionId) }));
    const candidates = line.candidates.map((link) => ({ ...link, fileVersionId: fileId(link.fileVersionId) }));
    const decision = line.decision;
    const basis = decision ? {
      ...decision.basis,
      fileVersionIds: decision.basis.fileVersionIds.map(fileId),
      allocations: decision.basis.allocations.map((link) => ({ ...link, fileVersionId: fileId(link.fileVersionId) })),
    } : null;
    return {
      ...line, allocations, candidates,
      reasons: line.proofReason ? [line.proofReason] : [],
      linkMode: allocations.some(({ origin }) => origin === "manual") ? "manual" : "auto",
      decision: decision && basis ? { ...decision, basis, basisFingerprint: await operationFingerprint(basis) } : null,
    };
  }));
  const bind = (query: string, data: unknown) => db.prepare(query).bind(...scopeArgs(scope), generation, JSON.stringify(data));
  return [
    bind(`
      INSERT INTO review_bank_lines
        (owner_id, company_id, period, generation, line_id, ordinal, date, description, reference,
         money_out_sen, money_in_sen, balance_sen, party_key, category, proof_state, proof_reasons,
         review_category, link_mode, note)
      SELECT ?1, ?2, ?3, ?4, value->>'id', value->>'ordinal', value->>'date', value->>'description',
        value->>'reference', value->>'moneyOutSen', value->>'moneyInSen', value->>'balanceSen',
        value->>'description', value->>'category', value->>'proofState', value->'reasons',
        value->>'reviewCategory', value->>'linkMode', value->>'note'
      FROM json_each(?5)
    `, lines),
    bind(`
      INSERT INTO review_evidence_allocations (owner_id,company_id,period,generation,line_id,file_version_id,amount_sen,origin)
      SELECT ?1,?2,?3,?4, line.value->>'id', link.value->>'fileVersionId', link.value->>'amountSen', link.value->>'origin'
      FROM json_each(?5) AS line, json_each(line.value,'$.allocations') AS link
    `, lines),
    bind(`
      INSERT INTO review_evidence_candidates (owner_id,company_id,period,generation,line_id,file_version_id,reason)
      SELECT ?1,?2,?3,?4, line.value->>'id', link.value->>'fileVersionId', link.value->>'reason'
      FROM json_each(?5) AS line, json_each(line.value,'$.candidates') AS link
    `, lines),
    bind(`
      INSERT INTO review_warnings (owner_id,company_id,period,generation,line_id,code,reason,input_basis)
      SELECT ?1,?2,?3,?4, line.value->>'id', warning.value->>'code', warning.value->>'reason',
        json_object('allocations', json_extract(line.value,'$.allocations'),
          'candidates', json_extract(line.value,'$.candidates'), 'proofState', line.value->>'proofState')
      FROM json_each(?5) AS line, json_each(line.value,'$.warnings') AS warning
    `, lines),
    bind(`
      INSERT INTO review_decisions (owner_id,company_id,period,generation,line_id,decision_id,action,note,assumption,
        category,actor,decided_at,basis_fingerprint,input_basis)
      SELECT ?1,?2,?3,?4, value->>'id', 'sample-' || (value->>'id'), value->>'$.decision.action',
        value->>'$.decision.note', value->>'$.decision.note', value->>'$.decision.category', ?1,
        value->>'$.decision.decidedAt', value->>'$.decision.basisFingerprint', value->'$.decision.basis'
      FROM json_each(?5) WHERE value->>'$.decision.action' IS NOT NULL
    `, lines),
  ];
}

function prepareActivation(db: D1Database, scope: StoredReviewScope, generation: string) {
  const selected = scopeArgs(scope);
  const { statement } = sampleDataset;
  return [
    db.prepare(`
      UPDATE review_months SET statement_generation = ?4, statement_file_version_id = ?4, statement_source = 'csv',
        opening_balance_sen = ?5, closing_balance_sen = ?6 WHERE ${whereScope}
    `).bind(...selected, generation, statement.openingBalanceSen, statement.closingBalanceSen),
    db.prepare(`
      UPDATE review_upload_operations SET state = 'failed', error = ?4, expires_at = NULL,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE ${whereScope} AND kind IN ('statement', 'proof')
        AND state IN ('reserved', 'staged', 'validating', 'awaiting_confirmation')
    `).bind(...selected, JSON.stringify({ code: "STALE_REVISION", message: changed })),
    db.prepare(`
      DELETE FROM review_check_jobs WHERE ${whereScope} AND status IN ('queued', 'running')
    `).bind(...selected),
  ];
}

export async function loadReviewSample(
  db: D1Database, bucket: R2Bucket, scope: StoredReviewScope, input: SampleRequest, idempotencyKey: string,
): Promise<ReviewResult<ReviewSnapshot>> {
  if (scope.companyId !== "primary" || scope.period !== sampleDataset.period) return reviewFailure("NOT_FOUND", missing);
  if (!/^[A-Za-z0-9._~-]{1,160}$/.test(idempotencyKey)) return reviewFailure("BAD_REQUEST", "Supply a valid Idempotency-Key.");
  if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) {
    return reviewFailure("BAD_REQUEST", "Supply the current review revision.");
  }

  const fingerprint = await operationFingerprint({ input, sampleId: sampleDataset.id, sampleVersion });
  const selected = scopeArgs(scope);
  const snapshot = async (): Promise<ReviewResult<ReviewSnapshot>> => {
    const data = await readReviewSnapshot(db, scope);
    return data ? { ok: true, data } : reviewFailure("NOT_FOUND", missing);
  };
  async function replay() {
    const recorded = await readReviewOperation(db, scope, idempotencyKey);
    if (!recorded) return null;
    if (recorded.kind !== "sample" || recorded.payloadFingerprint !== fingerprint || recorded.state !== "applied") return keyConflict();
    return snapshot();
  }
  const previous = await replay();
  if (previous) return previous;
  const [month, initial] = await Promise.all([
    readReviewMonth(db, scope),
    db.prepare(`SELECT (${occupied}) AS occupied`).bind(...selected).first<{ occupied: number }>(),
  ]);
  if (month.signedAt || month.revision !== input.expectedRevision || (!input.replaceConfirmed && initial?.occupied)) {
    const recorded = await replay();
    if (recorded) return recorded;
    if (month.signedAt) return reviewFailure("MONTH_LOCKED", "This month has been signed off.");
    if (month.revision !== input.expectedRevision) return reviewFailure("STALE_REVISION", changed);
    return reviewFailure("CONFIRMATION_REQUIRED", confirmation);
  }

  const generation = crypto.randomUUID();
  const statement = fileRecord(generation, sampleDataset.statement.original);
  const ids = new Map(sampleDataset.proofs.map(({ id }) => [id, crypto.randomUUID()]));
  const proofs = sampleDataset.proofs.map(({ id, original }) => fileRecord(ids.get(id)!, original));
  const staged = new Set<string>();
  let publicationStarted = false;
  try {
    const statements = [
      ...prepareSampleFiles(db, scope, statement, proofs),
      prepareSampleReadings(db, scope, ids),
      ...await prepareSampleLines(db, scope, generation, ids),
      ...prepareActivation(db, scope, generation),
    ];
    await stageOriginals(bucket, [statement, ...proofs], staged);
    publicationStarted = true;
    const result = await publishReviewMutation(db, scope, {
      expectedRevision: input.expectedRevision,
      expectedGeneration: month.statementGeneration,
      conditions: input.replaceConfirmed ? [] : [{
        sql: `NOT (${occupied})`,
        params: selected,
        error: { code: "CONFIRMATION_REQUIRED", message: confirmation },
      }],
      statements,
      operation: { idempotencyKey, kind: "sample", payloadFingerprint: fingerprint, result: { generation } },
    });
    if (result.ok) {
      if (result.data.generation !== generation) await discardStaged(bucket, staged);
      return snapshot();
    }

    if (result.error.code !== "SERVICE_UNAVAILABLE") {
      await discardStaged(bucket, staged);
      return result;
    }
  } catch {
    if (!publicationStarted) {
      await discardStaged(bucket, staged);
      return unavailable();
    }
  }

  // An interrupted D1 response can follow a successful commit. Verify which attempt
  // owns the receipt before attempting to delete any originals.
  const recovered = await readReviewOperation(db, scope, idempotencyKey).catch(() => undefined);
  if (recovered !== undefined) {
    if (recovered?.result && "generation" in recovered.result && recovered.result.generation === generation) return snapshot();
    await discardStaged(bucket, staged);
  }
  return unavailable();
}
