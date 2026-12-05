import { loadFixture } from "./fixtures.mjs";

const readingFields = ["date", "totalSen", "party", "documentNumber", "approvalSignature"];
const warningCodes = ["possible_duplicate", "amount_mismatch", "unsigned_voucher", "unusually_large"];

function gradeReadings(proofs, readings) {
  const observed = new Map(readings.map((reading) => [reading.id, reading]));
  const types = [];
  const fieldMismatches = [];
  const versions = new Map();
  for (const proof of proofs) {
    const actual = observed.get(proof.id);
    if (actual?.fields?.type !== proof.reading.type) {
      types.push({ id: proof.id, expected: proof.reading.type, actual: actual?.fields?.type ?? null });
    }
    const mismatches = readingFields.filter((name) => {
      const field = actual?.fields?.[name];
      return !field || field.value !== proof.reading[name].value
        || !Number.isFinite(field.confidence) || field.confidence < 0 || field.confidence > 1;
    });
    if (actual?.outcome !== proof.reading.readability) mismatches.push("readability");
    if (mismatches.length) fieldMismatches.push({ id: proof.id, fields: mismatches });

    if (actual && actual.outcome !== "failed") {
      const { modelVersion, promptVersion, schemaVersion } = actual;
      const version = { modelVersion, promptVersion, schemaVersion };
      versions.set(JSON.stringify(version), version);
    }
  }
  return {
    classifications: { correct: proofs.length - types.length, total: proofs.length, mismatches: types },
    extractedFields: {
      correct: proofs.length * (readingFields.length + 1)
        - fieldMismatches.reduce((sum, mismatch) => sum + mismatch.fields.length, 0),
      total: proofs.length * (readingFields.length + 1),
      mismatches: fieldMismatches,
    },
    versions: [...versions.values()],
    failedReads: proofs.filter((proof) => !observed.get(proof.id)?.fields).map((proof) => proof.id),
  };
}

function allocationsKey(allocations) {
  return JSON.stringify(allocations.map(({ fileVersionId, amountSen }) => [fileVersionId, amountSen])
    .sort(([leftId, leftAmount], [rightId, rightAmount]) => leftId.localeCompare(rightId) || leftAmount - rightAmount));
}

function gradeMatches(lines, actualLines) {
  const observed = new Map(actualLines.map((line) => [line.lineId, line]));
  const ids = new Set(lines.map((line) => line.id));
  const mismatches = [];
  const absentProofFalseMatches = [];
  const missedWarningLines = [];
  const falseWarningLines = [];
  const warnings = Object.fromEntries(warningCodes.map((code) => [
    code, { expected: 0, detected: 0, missed: [], falsePositives: [] },
  ]));
  let absentProofLines = 0;
  for (const line of lines) {
    const actual = observed.get(line.id);
    if (!actual || actual.proofState !== line.proofState
      || allocationsKey(actual.allocations) !== allocationsKey(line.allocations)) {
      mismatches.push({
        id: line.id,
        expected: { proofState: line.proofState, allocations: line.allocations },
        actual: actual ? { proofState: actual.proofState, allocations: actual.allocations } : null,
      });
    }
    if (line.knownAbsent) {
      absentProofLines += 1;
      if (actual?.proofState === "matched") absentProofFalseMatches.push(line.id);
    }
    const expected = new Set(line.warnings.map(({ code }) => code));
    const observedCodes = new Set(actual?.warningCodes ?? []);
    if (expected.size && !observedCodes.size) missedWarningLines.push(line.id);
    if (!expected.size && observedCodes.size) falseWarningLines.push(line.id);
    for (const code of warningCodes) {
      if (expected.has(code)) {
        warnings[code].expected += 1;
        if (observedCodes.has(code)) warnings[code].detected += 1;
        else warnings[code].missed.push(line.id);
      } else if (observedCodes.has(code)) {
        warnings[code].falsePositives.push(line.id);
      }
    }
  }
  return {
    assignments: { correct: lines.length - mismatches.length, total: lines.length, mismatches },
    absentProofLines,
    absentProofFalseMatches,
    missedWarningLines,
    falseWarningLines,
    warnings,
    unexpectedLines: actualLines.filter((line) => !ids.has(line.lineId)).map((line) => line.lineId),
    duplicateLines: actualLines.length - observed.size,
  };
}

export default async function assertReview(output, context = {}) {
  const { dataset, manifestVersion } = await loadFixture(context.vars?.dataset, process.env.KINO_EVAL_MANIFEST);
  const result = typeof output === "string" ? JSON.parse(output) : output;
  if (result.datasetId !== dataset.id || result.manifestVersion !== manifestVersion
    || (result.readings === null && result.lines === null)) {
    return { pass: false, score: 0, reason: "Evaluation output does not match the fixture configuration." };
  }

  const report = { dataset: dataset.id, manifestVersion };
  const failures = [];
  if (result.readings !== null) {
    report.reading = gradeReadings(dataset.proofs, result.readings);
    const { correct, total } = report.reading.classifications;
    if (correct / total < 0.9) failures.push("Classification accuracy is below 90%");
  }
  if (result.lines !== null) {
    report.matching = gradeMatches(dataset.lines, result.lines);
    const match = report.matching;
    if (match.assignments.correct / match.assignments.total < 0.9) {
      failures.push("Assignment accuracy is below 90%");
    }
    if (match.absentProofFalseMatches.length) failures.push("Absent-proof lines were marked Matched");
    if (match.missedWarningLines.length || Object.values(match.warnings).some(({ missed }) => missed.length)) {
      failures.push("Expected line warnings were missed");
    }
    if (match.falseWarningLines.length > 2) failures.push("More than two clean lines were flagged");
    if (match.unexpectedLines.length || match.duplicateLines) failures.push("Unexpected or duplicate line results");
  }
  return {
    pass: failures.length === 0,
    score: failures.length === 0 ? 1 : 0,
    reason: [failures.join(". "), JSON.stringify(report)].filter(Boolean).join("\n"),
  };
}
