/// <reference types="vite/client" />

import manifest from "../../../examples/month-end-review/manifest.json";
import type { Allocation, LineWarning, ProofReading, ReviewDecision, ReviewRow } from "../../review/contract";

export type SampleOriginal = {
  path: string;
  filename: string;
  mime: string;
  bytes: number;
  sha256: string;
};

type SampleLine = Pick<ReviewRow,
  "id" | "ordinal" | "date" | "description" | "reference" | "moneyOutSen" | "moneyInSen"
  | "balanceSen" | "category" | "proofState" | "reviewCategory" | "warnings" | "note"
> & {
  proofReason: string | null;
  allocations: Allocation[];
  candidates: { fileVersionId: string; reason: string }[];
  decision: Pick<ReviewDecision, "action" | "note" | "decidedAt"> & {
    category: ReviewRow["category"];
    basis: {
      fileVersionIds: string[];
      allocations: Allocation[];
      warningCodes: LineWarning["code"][];
      proofState: ReviewRow["proofState"];
    };
  } | null;
};

type SampleDataset = {
  id: string;
  period: string;
  statement: {
    original: SampleOriginal;
    openingBalanceSen: number;
    closingBalanceSen: number;
  };
  proofs: {
    id: string;
    original: SampleOriginal;
    reading: ProofReading;
    eligibility: { status: string; reason: string | null };
  }[];
  lines: SampleLine[];
};

export const sampleDataset = manifest.datasets.preprocessed as SampleDataset;
export const sampleVersion = manifest.schemaVersion;

// The Worker bundle carries the synthetic bytes. Public assets expose none of these paths.
const inlineOriginals = import.meta.glob([
  "../../../examples/month-end-review/originals/archive/*",
  "../../../examples/month-end-review/originals/preprocessed/*",
], { eager: true, query: "?url&inline", import: "default" });

export async function readSampleOriginal(original: SampleOriginal): Promise<ArrayBuffer> {
  const inline: unknown = inlineOriginals[`../../../examples/month-end-review/${original.path}`];
  if (typeof inline !== "string" || !inline.startsWith("data:") || !inline.includes(";base64,")) {
    throw new Error("A bundled sample original is unavailable.");
  }
  const bytes = Uint8Array.from(atob(inline.slice(inline.indexOf(",") + 1)), (character) => character.charCodeAt(0));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const digest = Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
  if (bytes.length !== original.bytes || digest !== original.sha256) {
    throw new Error("A bundled sample original failed digest validation.");
  }
  return bytes.buffer;
}
