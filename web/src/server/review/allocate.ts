import type {
  Allocation, LineMatch, MatchInput, MatchLine, MatchProof, MatchResult,
} from "../../review/contract";

const toleranceSen = 5;
const searchLimit = 8_192;
const genericPartyTokens = new Set([
  "account", "bank", "berhad", "business", "cash", "company", "enterprise", "group", "hardware",
  "construction", "engineering", "retail", "products", "manufacturing",
  "industrial", "industries", "malaysia", "materials", "payment", "services", "store", "supplies",
  "supply", "trading", "transfer", "wholesale",
]);
const legalSuffix = /(?:^| )(?:sdn bhd|sendirian berhad|s b|bhd|berhad|ltd|limited|llp|plc|inc|llc|pte ltd|pl t|plt)$/;
const transferPrefix = /^(?:duit now|duitnow|online transfer|fund transfer|instant transfer|ibg|giro|fp x|fpx|transfer to|transfer from|payment to|payment from)(?: |$)/;

function words(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function normalizeParty(value: string): string {
  let normalized = words(value);
  while (transferPrefix.test(normalized)) normalized = normalized.replace(transferPrefix, "");
  while (legalSuffix.test(normalized)) normalized = normalized.replace(legalSuffix, "").trim();
  return normalized;
}

export function civilDay(date: string): number {
  return Date.parse(date + "T00:00:00.000Z") / 86_400_000;
}

export function statementKind(line: Pick<MatchLine, "description" | "reference" | "moneyOutSen">) {
  if (line.moneyOutSen > 0) {
    const description = words(line.description);
    if (description === "atm" || (/\batm\b/.test(description) && /\b(?:cash|withdrawals?|wdl)\b/.test(description))) return "atm";
    if (/\b(?:bank charges?|bank fees?|monthly account fees?|monthly service charges?)\b/.test(description)) return "bank_fee";
  }
  return "payment";
}

function distinctiveTokens(value: string) {
  return value.split(" ").filter((token) => /\p{L}/u.test(token) && token.length >= 3 && !genericPartyTokens.has(token));
}

function isPartyVariant(left: string, right: string) {
  if (left === right) return left.split(" ").some((token) => /\p{L}/u.test(token) && !genericPartyTokens.has(token));
  const leftTokens = distinctiveTokens(left);
  const rightTokens = distinctiveTokens(right);
  if (!leftTokens.length || !rightTokens.length) return false;
  const [shorter, longer] = leftTokens.length <= rightTokens.length
    ? [leftTokens, rightTokens] : [rightTokens, leftTokens];
  return shorter.every((token) => longer.includes(token));
}

type IndexedLine = {
  source: MatchLine;
  id: string;
  amount: number;
  party: string;
  day: number;
  incoming: boolean;
  kind: ReturnType<typeof statementKind>;
};
type IndexedProof = {
  source: MatchProof;
  id: string;
  amount: number;
  party: string;
  day: number;
  number: string;
};
type Candidate = { proof: IndexedProof; explicit: boolean };
type Plan = { entries: { lineId: string; fileVersionId: string; amountSen: number }[]; full: boolean };

function partyAgrees(left: string, right: string, known: Set<string>) {
  if (!isPartyVariant(left, right)) return false;
  if (left === right) return true;
  return !Array.from(known).some((party) =>
    party !== left && party !== right && (isPartyVariant(left, party) || isPartyVariant(right, party)));
}

function explicitReference(line: IndexedLine, proof: IndexedProof) {
  if (!proof.number) return false;
  const reference = " " + words(line.source.reference) + " ";
  const description = " " + words(line.source.description) + " ";
  const identifier = " " + proof.number + " ";
  if (/^\d+$/.test(proof.number)) return reference.includes(identifier);
  return reference.includes(identifier) || description.includes(identifier);
}

function compatibleDirection(incoming: boolean, { source }: IndexedProof) {
  switch (source.reading.type) {
    case "sales_invoice": return incoming;
    case "supplier_invoice":
    case "bill":
    case "payment_voucher": return !incoming;
    case "receipt":
    case "delivery_order": return true;
    default: return false;
  }
}

function withinPaymentWindow(payment: number, document: number) {
  const days = payment - document;
  return days >= -3 && days <= 60;
}

function eligibleCandidates(
  lines: IndexedLine[], currentProofs: MatchProof[], period: string,
): { byLine: Map<string, Candidate[]>; balances: Map<string, number>; exclusions: MatchResult["proofExclusions"] } {
  const proofs: IndexedProof[] = [];
  const digests = new Map<string, string>();
  const exclusions: MatchResult["proofExclusions"] = [];
  const manualVersions = new Set(lines.flatMap(({ source }) =>
    (source.manualAllocations ?? []).filter(({ amountSen }) => Number.isSafeInteger(amountSen) && amountSen > 0)
      .map(({ fileVersionId }) => fileVersionId)));
  const manualDigestVersions = new Map<string, Set<string>>();
  for (const proof of currentProofs) {
    if (!manualVersions.has(proof.fileVersionId) || !proof.usableForMatching || proof.reason) continue;
    const versions = manualDigestVersions.get(proof.digest) ?? new Set<string>();
    versions.add(proof.fileVersionId);
    manualDigestVersions.set(proof.digest, versions);
  }
  const ordered = [...currentProofs].sort((a, b) =>
    Number(manualVersions.has(b.fileVersionId)) - Number(manualVersions.has(a.fileVersionId))
    || a.fileVersionId.localeCompare(b.fileVersionId, "en"));
  for (const proof of ordered) {
    const { reading } = proof;
    const party = normalizeParty(reading.party.value ?? "");
    const day = reading.date.value ? civilDay(reading.date.value) : NaN;
    const amount = reading.totalSen.value ?? 0;
    let reason = proof.reason;
    if (reading.type === "quotation") reason ??= "A quotation summarizes proposed prices.";
    if (reading.type === "other") reason ??= "The document does not establish a transaction.";
    if (reading.readability !== "readable") reason ??= "The original is unreadable.";
    if (!proof.usableForMatching || !party || !Number.isFinite(day)) reason ??= "The matching facts need verification.";
    if ((!Number.isSafeInteger(amount) || amount <= 0) && reading.type !== "delivery_order") {
      reason ??= "The original has no verified monetary amount.";
    }
    if ((manualDigestVersions.get(proof.digest)?.size ?? 0) > 1) {
      reason ??= "Conflicting saved links reference identical originals. Verify which file carries the evidence.";
    }
    const representative = digests.get(proof.digest);
    if (representative) reason ??= `Identical to another current original (${representative}).`;
    if (reason) {
      exclusions.push({ fileVersionId: proof.fileVersionId, reason });
      continue;
    }

    digests.set(proof.digest, proof.fileVersionId);
    const number = reading.documentNumber.confidence >= 0.85 ? words(reading.documentNumber.value ?? "") : "";
    proofs.push({ source: proof, id: proof.fileVersionId, amount: Math.max(0, amount), party, day, number });
  }

  const knownParties = new Set([...lines.map((line) => line.party), ...proofs.map((proof) => proof.party)]);
  const byLine = new Map<string, Candidate[]>(lines.map((line) => [line.id, []]));
  const balances = new Map<string, number>();
  const start = new Date(period + "-01T00:00:00.000Z");
  const monthStart = start.getTime() / 86_400_000;
  start.setUTCMonth(start.getUTCMonth() + 1);
  const monthEnd = start.getTime() / 86_400_000 - 1;
  for (const proof of proofs) {
    const matchingParty = lines.filter((line) => line.kind === "payment"
      && compatibleDirection(line.incoming, proof) && partyAgrees(line.party, proof.party, knownParties));
    const compatible = matchingParty.filter((line) =>
      withinPaymentWindow(line.day, proof.day)
      && (proof.source.reading.type !== "receipt" || proof.day >= monthStart || explicitReference(line, proof)));

    const outsideWindow = matchingParty.length
      ? matchingParty.every((line) => !withinPaymentWindow(line.day, proof.day))
      : proof.day < monthStart - 60 || proof.day > monthEnd + 3;
    if (outsideWindow || (proof.source.reading.type === "receipt" && proof.day < monthStart && !compatible.length)) {
      exclusions.push({
        fileVersionId: proof.id,
        reason: outsideWindow
          ? "This document falls outside the applicable payment dates."
          : "This earlier receipt has no payment reference linking it to the selected month.",
      });
      continue;
    }
    balances.set(proof.id, proof.amount);
    for (const line of compatible) byLine.get(line.id)!.push({ proof, explicit: explicitReference(line, proof) });
  }
  return { byLine, balances, exclusions };
}

type Subsets<Item> = { choices: Item[][]; exhausted: boolean };

function findSubsets<Item>(
  items: Item[], amount: (item: Item) => number, minSize: number, minimum: number, maximum: number,
  budget: { remaining: number },
): Subsets<Item> {
  if (items.length > 80) return { choices: [], exhausted: true };
  const choices: Item[][] = [];
  const included: Item[] = [];
  let exhausted = false;

  function search(start: number, sum: number) {
    if (sum > maximum || choices.length > 1 || exhausted) return;
    if (--budget.remaining < 0) {
      exhausted = true;
      return;
    }
    if (included.length >= minSize && sum >= minimum) choices.push([...included]);
    for (let index = start; index < items.length && choices.length < 2 && !exhausted; index++) {
      included.push(items[index]);
      search(index + 1, sum + amount(items[index]));
      included.pop();
    }
  }

  search(0, 0);
  return { choices, exhausted };
}

function reserveManual(
  lines: IndexedLine[], byLine: Map<string, Candidate[]>, balances: Map<string, number>,
  allocated: Map<string, Allocation[]>, disputed: Set<string>,
) {
  const accepted = new Map<string, Allocation[]>();
  const requested = new Map<string, number>();
  const invalid = new Set<string>();
  for (const line of lines) {
    const manual = line.source.manualAllocations;
    if (!manual || line.kind !== "payment") continue;
    const candidates = new Set(byLine.get(line.id)?.map(({ proof }) => proof.id));
    const seen = new Set<string>();
    const valid: Allocation[] = [];
    for (const allocation of manual) {
      if (!candidates.has(allocation.fileVersionId) || seen.has(allocation.fileVersionId)
        || !Number.isSafeInteger(allocation.amountSen) || allocation.amountSen <= 0
        || allocation.amountSen > (balances.get(allocation.fileVersionId) ?? 0)) {
        invalid.add(line.id);
        continue;
      }
      seen.add(allocation.fileVersionId);
      valid.push({ ...allocation, origin: "manual" });
    }
    if (!Number.isSafeInteger(valid.reduce((sum, allocation) => sum + allocation.amountSen, 0))) invalid.add(line.id);
    if (invalid.has(line.id)) continue;
    accepted.set(line.id, valid);
    for (const { fileVersionId, amountSen } of valid) {
      requested.set(fileVersionId, (requested.get(fileVersionId) ?? 0) + amountSen);
    }
  }
  for (const [id, total] of requested) {
    if (total > balances.get(id)!) disputed.add(id);
  }
  for (const [lineId, allocations] of accepted) {
    if (allocations.some(({ fileVersionId }) => disputed.has(fileVersionId))) {
      invalid.add(lineId);
      continue;
    }
    allocated.set(lineId, allocations);
    for (const { fileVersionId, amountSen } of allocations) {
      balances.set(fileVersionId, balances.get(fileVersionId)! - amountSen);
    }
  }
  return invalid;
}

function reserveAutomatic(
  lines: IndexedLine[], candidatesFor: (line: IndexedLine) => Candidate[],
  balances: Map<string, number>, allocated: Map<string, Allocation[]>,
  disputed: Set<string>, ambiguous: Set<string>, explicit: boolean,
  companions: { line: IndexedLine; proofId: string }[] = [],
) {
  const rows = new Map<string, Plan[]>(lines.map((line) => [line.id, []]));
  const budgets = new Map<string, { remaining: number }>();
  const installments = new Map<string, IndexedLine[]>();
  const searchDisputes = new Map<string, Set<string>>();
  function budgetFor(party: string) {
    const budget = budgets.get(party) ?? { remaining: searchLimit };
    budgets.set(party, budget);
    return budget;
  }
  function available(id: string) {
    return disputed.has(id) ? 0 : balances.get(id) ?? 0;
  }
  function addPlan(plan: Plan) {
    for (const lineId of new Set(plan.entries.map((entry) => entry.lineId))) {
      const options = rows.get(lineId) ?? [];
      options.push(plan);
      rows.set(lineId, options);
    }
  }
  function addExhausted(lineId: string, ids: string[]) {
    const proofs = searchDisputes.get(lineId) ?? new Set<string>();
    for (const id of ids) proofs.add(id);
    searchDisputes.set(lineId, proofs);
  }

  for (const line of lines) {
    const all = candidatesFor(line).filter(({ proof }) => proof.amount > 0);
    const funded = all.filter(({ proof }) => available(proof.id) > 0);
    if (!funded.length) continue;
    const makePlan = (group: Candidate[]) => {
      const entries = group.map(({ proof }) => ({
        lineId: line.id, fileVersionId: proof.id, amountSen: available(proof.id),
      }));
      const amount = entries.reduce((sum, item) => sum + item.amountSen, 0);
      if (Number.isSafeInteger(amount)) addPlan({ entries, full: Math.abs(amount - line.amount) <= toleranceSen });
    };

    if (explicit) {
      const byNumber = new Map<string, Candidate[]>();
      for (const candidate of all) {
        const group = byNumber.get(candidate.proof.number) ?? [];
        group.push(candidate);
        byNumber.set(candidate.proof.number, group);
      }
      if ([...byNumber.values()].some((group) => group.length > 1)) {
        addExhausted(line.id, funded.map(({ proof }) => proof.id));
      } else {
        makePlan(funded);
      }
    } else {
      const { choices, exhausted } = findSubsets(funded, ({ proof }) => available(proof.id), 1,
        line.amount - toleranceSen, line.amount + toleranceSen, budgetFor(line.party));
      if (exhausted) addExhausted(line.id, funded.map(({ proof }) => proof.id));
      for (const group of choices) makePlan(group);
      if (!choices.length && !exhausted) {
        const partial = funded.filter(({ proof }) => available(proof.id) < line.amount);
        if (partial.length === 1) makePlan(partial);
        else if (partial.length > 1) addExhausted(line.id, partial.map(({ proof }) => proof.id));
      }
    }
    if (all.length === 1 && funded.length === 1 && available(funded[0].proof.id) > line.amount
      && ["supplier_invoice", "sales_invoice"].includes(funded[0].proof.source.reading.type)) {
      const proofId = funded[0].proof.id;
      const payments = installments.get(proofId) ?? [];
      payments.push(line);
      installments.set(proofId, payments);
    }
  }

  for (const { line, proofId } of companions) {
    const related = installments.get(proofId);
    if (related?.some((payer) => payer.party === line.party) && available(proofId) > line.amount) {
      related.push(line);
    }
  }
  for (const [fileVersionId, related] of installments) {
    if (related.length < 2) continue;
    const balance = available(fileVersionId);
    const { choices, exhausted } = findSubsets(related, (line) => line.amount, 2,
      balance, balance, budgetFor(related[0].party));
    if (exhausted || choices.length > 1) {
      for (const line of related) addExhausted(line.id, [fileVersionId]);
    } else if (choices.length === 1) {
      addPlan({
        full: true,
        entries: choices[0].map((line) => ({ lineId: line.id, fileVersionId, amountSen: line.amount })),
      });
    }
  }

  const claims = new Map<string, Set<Plan>>();
  const unknown = new Set([...searchDisputes.values()].flatMap((ids) => [...ids]));
  for (const [lineId, options] of rows) {
    const full = options.filter((option) => option.full);
    rows.set(lineId, full.length ? full : options);
    for (const option of rows.get(lineId)!) {
      for (const { fileVersionId } of option.entries) {
        const users = claims.get(fileVersionId) ?? new Set<Plan>();
        users.add(option);
        claims.set(fileVersionId, users);
      }
    }
  }
  // Resolve against the same candidate set before booking any balances.
  const winners = new Set<Plan>();
  for (const plan of new Set([...rows.values()].flat())) {
    const uncontested = plan.entries.every(({ lineId, fileVersionId }) =>
      rows.get(lineId)?.length === 1 && rows.get(lineId)?.[0] === plan
      && claims.get(fileVersionId)?.size === 1 && !unknown.has(fileVersionId)
      && !searchDisputes.has(lineId));
    if (uncontested) winners.add(plan);
  }
  for (const [lineId, options] of rows) {
    if (!searchDisputes.has(lineId) && (!options.length || options.some((plan) => winners.has(plan)))) continue;
    ambiguous.add(lineId);
    for (const id of searchDisputes.get(lineId) ?? []) disputed.add(id);
    for (const plan of options) for (const entry of plan.entries) disputed.add(entry.fileVersionId);
  }
  for (const plan of winners) {
    for (const { lineId, fileVersionId, amountSen } of plan.entries) {
      const entries = allocated.get(lineId) ?? [];
      entries.push({ fileVersionId, amountSen, origin: "auto" });
      allocated.set(lineId, entries);
      balances.set(fileVersionId, balances.get(fileVersionId)! - amountSen);
    }
  }
}

export function allocateReview(input: MatchInput): MatchResult {
  const lines: IndexedLine[] = input.lines.map((source) => ({
    source,
    id: source.id,
    amount: source.moneyOutSen || source.moneyInSen,
    party: normalizeParty(source.party || source.description),
    day: civilDay(source.date),
    incoming: source.moneyInSen > 0,
    kind: statementKind(source),
  }));
  const { byLine, balances, exclusions } = eligibleCandidates(lines, input.currentProofs, input.scope.period);
  const allocated = new Map<string, Allocation[]>();
  const disputed = new Set<string>();
  const ambiguous = new Set<string>();
  const invalidManual = reserveManual(lines, byLine, balances, allocated, disputed);
  const automatic = lines.filter((line) => line.source.manualAllocations === null && line.kind === "payment");
  const explicit = new Set(automatic.filter((line) => byLine.get(line.id)?.some((item) => item.explicit
    && item.proof.amount > 0)).map((line) => line.id));
  const implicit = automatic.filter((line) => !explicit.has(line.id));
  const companions = implicit.flatMap((line) => {
    const monetary = byLine.get(line.id)!.filter(({ proof }) => proof.amount > 0);
    return monetary.length === 1 ? [{ line, proofId: monetary[0].proof.id }] : [];
  });
  reserveAutomatic(automatic.filter((line) => explicit.has(line.id)),
    (line) => byLine.get(line.id)!.filter((item) => item.explicit), balances, allocated, disputed, ambiguous, true, companions);
  reserveAutomatic(implicit.filter((line) => !allocated.has(line.id)),
    (line) => byLine.get(line.id)!, balances, allocated, disputed, ambiguous, false);

  const results = lines.map<LineMatch>((line) => {
    const allocations = allocated.get(line.id) ?? [];
    const candidates = (byLine.get(line.id) ?? []).map(({ proof, explicit }) => ({
      fileVersionId: proof.id,
      availableSen: balances.get(proof.id) ?? 0,
      reason: proof.amount === 0 ? "This delivery order can corroborate other proof."
        : explicit ? "The transaction references this document." : "The party and payment dates match.",
    }));
    const total = allocations.reduce((sum, item) => sum + item.amountSen, 0);
    if (line.kind !== "payment") {
      return { lineId: line.id, allocations, candidates, proofState: "no_proof_expected",
        reasons: [line.kind === "atm" ? "An ATM withdrawal needs a payment purpose." : "This charge appears on the bank statement."] };
    }
    if (total > 0) {
      const covered = Math.abs(total - line.amount) <= toleranceSen;
      const formatted = new Intl.NumberFormat("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return { lineId: line.id, allocations, candidates, proofState: covered ? "matched" : "partly_matched",
        reasons: covered ? [] : [`Linked proof totals RM${formatted.format(total / 100)} for a transaction of RM${formatted.format(line.amount / 100)}.`] };
    }
    let reason = "No applicable verified proof covers this transaction.";
    if (invalidManual.has(line.id)) reason = "The saved links need verification against the current proof and amounts.";
    else if (line.source.manualAllocations !== null) reason = "Automatic matching is paused for this transaction.";
    else if (ambiguous.has(line.id) || candidates.some(({ fileVersionId }) => disputed.has(fileVersionId))) {
      reason = "Multiple possible matches. Review the candidate proof.";
    }
    return { lineId: line.id, allocations, candidates, proofState: "missing_proof", reasons: [reason] };
  });
  return { revision: input.revision, statementGeneration: input.statementGeneration, lines: results, proofExclusions: exclusions };
}
