import type {
  FallbackEvidence, LineMatch, LineWarning, MatchInput, MatchResult, QueueCategory, ReviewMatcher,
  ReviewRow, ReviewSummary,
} from "../../review/contract";
import { allocateReview, civilDay, normalizeParty, statementKind } from "./allocate";

const ringgit = new Intl.NumberFormat("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 3 });
const rm = (sen: number) => "RM" + ringgit.format(sen / 100);

export function fallbackEvidence(category: QueueCategory | null): FallbackEvidence[] {
  return category === "missing_proof"
    ? ["supplier_copy", "bank_transfer_record", "supplier_statement", "signed_payment_voucher"]
    : [];
}

export function summarizeReviewRows(rows: readonly ReviewRow[]): ReviewSummary {
  const counts = { needsAttention: 0, matched: 0, missingProof: 0, flagged: 0, assumed: 0 };
  for (const row of rows) {
    if (row.reviewCategory) counts.needsAttention++;
    if (row.proofState === "matched") counts.matched++;
    if (row.reviewCategory === "missing_proof") counts.missingProof++;
    if (row.reviewCategory === "flagged") counts.flagged++;
    if (row.decision?.action === "assume") counts.assumed++;
  }
  const total = rows.length;
  const clear = total - counts.needsAttention;
  return { total, clear, percentComplete: total ? Math.round(100 * clear / total) : 0, ...counts };
}

export function reviewEvidenceBasis(line: LineMatch, warnings: LineWarning[], category: QueueCategory | null) {
  return {
    proofState: line.proofState,
    reviewCategory: category,
    allocations: [...line.allocations].sort((a, b) => a.fileVersionId.localeCompare(b.fileVersionId, "en")),
    fileVersionIds: [...new Set([
      ...line.allocations.map((allocation) => allocation.fileVersionId),
      ...(category === "missing_proof" ? line.candidates.map((candidate) => candidate.fileVersionId) : []),
    ])].sort(),
    warningCodes: warnings.map(({ code }) => code).sort(),
    warningReasons: warnings.map(({ reason }) => reason).sort(),
  };
}

export function classifyReview(input: MatchInput, matches: MatchResult = allocateReview(input)) {
  const byProof = new Map(input.currentProofs.map((proof) => [proof.fileVersionId, proof]));
  const byLine = new Map(input.lines.map((line) => [line.id, line]));
  const outgoing = input.lines.map((line) => line.moneyOutSen).filter((amount) => amount > 0).sort((a, b) => a - b);
  const median = outgoing.length
    ? (outgoing[Math.floor((outgoing.length - 1) / 2)] / 2 + outgoing[Math.floor(outgoing.length / 2)] / 2)
    : 0;

  const paymentGroups = new Map<string, LineMatch[]>();
  function groupKey(match: LineMatch) {
    const line = byLine.get(match.lineId)!;
    const party = normalizeParty(line.party || line.description);
    return party && statementKind(line) === "payment"
      ? JSON.stringify([party, line.moneyInSen - line.moneyOutSen]) : null;
  }
  function supportingIds(match: LineMatch) {
    return new Set([...match.allocations, ...match.candidates].map(({ fileVersionId }) => fileVersionId)
      .filter((id) => (byProof.get(id)?.reading.totalSen.value ?? 0) > 0));
  }
  for (const match of matches.lines) {
    const key = groupKey(match);
    if (!key) continue;
    const group = paymentGroups.get(key) ?? [];
    group.push(match);
    paymentGroups.set(key, group);
  }

  const lines = matches.lines.map((match) => {
    const line = byLine.get(match.lineId)!;
    const warnings: LineWarning[] = [];
    const byPeer = new Map<string, Set<string>>();
    const support = supportingIds(match);
    const key = groupKey(match);
    for (const peer of key ? paymentGroups.get(key) ?? [] : []) {
      if (peer.lineId === line.id) continue;
      const { date } = byLine.get(peer.lineId)!;
      if (Math.abs(civilDay(line.date) - civilDay(date)) > 3) continue;
      const shared = [...supportingIds(peer)].filter((id) => support.has(id));
      if (shared.length !== 1) continue;
      const dates = byPeer.get(shared[0]) ?? new Set<string>();
      dates.add(date);
      byPeer.set(shared[0], dates);
    }
    if (byPeer.size) {
      const reasons = [...byPeer].sort(([a], [b]) => a.localeCompare(b, "en")).map(([id, dates]) => {
        const document = byProof.get(id)?.reading.documentNumber.value || "the shared proof";
        return `Same payee and amount on ${[...dates].sort().join(", ")} with only ${document} applicable to both.`;
      });
      warnings.push({ code: "possible_duplicate", reason: reasons.join(" ") });
    }
    const bankAmount = line.moneyOutSen || line.moneyInSen;
    const evidenceAmount = match.allocations.reduce((total, allocation) => total + allocation.amountSen, 0);
    const difference = Math.abs(bankAmount - evidenceAmount);
    if (evidenceAmount > 0 && difference > 100) {
      warnings.push({ code: "amount_mismatch",
        reason: `Bank shows ${rm(bankAmount)} and linked evidence totals ${rm(evidenceAmount)}. Difference ${rm(difference)}.` });
    }
    const unsigned = match.allocations.flatMap(({ fileVersionId }) => {
      const reading = byProof.get(fileVersionId)?.reading;
      return reading?.type === "payment_voucher" && reading.approvalSignature.value !== true
        ? [reading.documentNumber.value || "Linked payment voucher"] : [];
    }).sort();
    if (unsigned.length) {
      warnings.push({ code: "unsigned_voucher", reason: `No approval signature detected on ${unsigned.join(", ")}.` });
    }
    if (line.moneyOutSen > 500_000 && line.moneyOutSen > 3 * median) {
      warnings.push({ code: "unusually_large",
        reason: `The ${rm(line.moneyOutSen)} payment exceeds RM5,000.00 and three times the median outgoing payment of ${rm(median)}.` });
    }
    const reviewCategory: QueueCategory | null = match.proofState === "missing_proof" || match.proofState === "partly_matched"
      ? "missing_proof" : statementKind(line) === "atm" ? "payment_purpose" : warnings.length ? "flagged" : null;
    const basis = reviewEvidenceBasis(match, warnings, reviewCategory);
    return { ...match, warnings, reviewCategory, basis, decisionBasis: JSON.stringify(basis) };
  });
  return { ...matches, lines };
}

export const reviewMatcher: ReviewMatcher = { match: classifyReview };
