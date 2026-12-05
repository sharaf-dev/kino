import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadFixture } from "./fixtures.mjs";

/** @typedef {import("../../src/review/contract").ProofReader} ProofReader */
/** @typedef {import("../../src/review/contract").ReviewMatcher} ReviewMatcher */
/** @typedef {import("../../src/review/contract").ProofReading} ProofReading */
/** @typedef {import("../../src/review/contract").MatchProof} MatchProof */
/** @typedef {import("../../src/review/contract").StoredReviewScope} StoredReviewScope */

async function readProof(reader, scope, proof, originalPath) {
  const { original } = proof;
  const bytes = await readFile(originalPath(original.path));
  if (bytes.length !== original.bytes || createHash("sha256").update(bytes).digest("hex") !== original.sha256) {
    throw new Error("Fixture original failed digest validation");
  }

  try {
    const result = await reader.read({
      scope,
      file: {
        fileVersionId: proof.id,
        filename: original.filename,
        contentType: original.mime,
        bytes: Uint8Array.from(bytes).buffer,
      },
    });
    if (result.outcome === "failed") {
      return { id: proof.id, outcome: "failed" };
    }
    const { modelVersion, promptVersion, schemaVersion } = result;
    const { type, readability, date, totalSen, party, documentNumber, approvalSignature } = result.fields;
    return {
      id: proof.id, outcome: result.outcome, modelVersion, promptVersion, schemaVersion,
      fields: { type, readability, date, totalSen, party, documentNumber, approvalSignature },
    };
  } catch {
    return { id: proof.id, outcome: "failed" };
  }
}

export function matchInput(dataset, scope, currentProofs) {
  return {
    scope,
    revision: 1,
    statementGeneration: "evaluation",
    lines: dataset.lines.map((line) => {
      const { id, ordinal, date, description, reference, moneyInSen, moneyOutSen, balanceSen } = line;
      const manualAllocations = line.allocations
        .filter(({ origin }) => origin === "manual")
        .map(({ fileVersionId, amountSen }) => ({ fileVersionId, amountSen }));
      return {
        id, ordinal, date, description, reference, moneyInSen, moneyOutSen, balanceSen,
        party: line.party === undefined ? description : line.party,
        manualAllocations: manualAllocations.length ? manualAllocations : null,
      };
    }),
    currentProofs,
  };
}

function currentVersions(proofs) {
  const slots = new Map();
  for (const proof of proofs) {
    const current = slots.get(proof.slotId);
    if (!current || proof.version > current.version) {
      slots.set(proof.slotId, proof);
    }
  }
  return [...slots.values()];
}

function readableMatchProof(proof) {
  return {
    ...proof,
    usableForMatching: proof.reading.readability === "readable",
    reason: proof.reading.readability === "unreadable" ? "Original is unreadable." : null,
  };
}

/**
 * @param {{
 *   reader?: ProofReader,
 *   matcher?: ReviewMatcher,
 *   prepareMatchProofs?: (input: {
 *     scope: StoredReviewScope,
 *     proofs: { fileVersionId: string, digest: string, reading: ProofReading | null }[],
 *   }) => Promise<MatchProof[]> | MatchProof[],
 * }} ports
 */
export function createReviewProvider(ports) {
  return {
    id: () => "kino-month-end-review",
    async callApi(_prompt, context) {
      const { dataset, manifestVersion, originalPath } = await loadFixture(
        context?.vars?.dataset,
        process.env.KINO_EVAL_MANIFEST,
      );
      const { reader, matcher, prepareMatchProofs } = ports;
      if (!reader && !matcher) {
        return { error: "The evaluation adapter must supply a reader, matcher, or both." };
      }
      if (reader && matcher && !prepareMatchProofs) {
        return { error: "Combined evaluation requires the production proof eligibility adapter." };
      }
      const scope = { ownerId: "evaluation", companyId: "evaluation", period: dataset.period };
      const readings = reader ? [] : null;
      if (reader) {
        for (const proof of dataset.proofs) {
          readings.push(await readProof(reader, scope, proof, originalPath));
        }
      }

      let lines = null;
      if (matcher) {
        const current = currentVersions(dataset.proofs);
        const observed = new Map(readings?.map(({ id, fields }) => [id, fields]));
        const proofs = current.map((proof) => ({
          fileVersionId: proof.id,
          digest: proof.original.sha256,
          reading: reader ? observed.get(proof.id) ?? null : proof.reading,
        }));
        const currentProofs = prepareMatchProofs
          ? await prepareMatchProofs({ scope, proofs })
          : proofs.map(readableMatchProof);
        const match = matcher.match(matchInput(dataset, scope, currentProofs));
        lines = match.lines.map(({ lineId, proofState, allocations, warnings }) => ({
          lineId,
          proofState,
          allocations: allocations.map(({ fileVersionId, amountSen }) => ({ fileVersionId, amountSen })),
          warningCodes: warnings.map(({ code }) => code),
        }));
      }
      return { output: JSON.stringify({ datasetId: dataset.id, manifestVersion, readings, lines }) };
    },
  };
}

export default class PromptfooReviewProvider {
  id() {
    return "kino-month-end-review";
  }

  async callApi(prompt, context) {
    const adapter = process.env.KINO_EVAL_ADAPTER;
    if (!adapter) return { error: "Set KINO_EVAL_ADAPTER to a module exporting the production port adapter." };
    try {
      const { default: ports } = await import(pathToFileURL(resolve(adapter)).href);
      return await createReviewProvider(ports).callApi(prompt, context);
    } catch {
      return { error: "The evaluation adapter or fixture failed. Check the adapter path, port interfaces and fixture digests." };
    }
  }
}
