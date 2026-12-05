import type { ProofState, ProofType, ReviewSnapshot, StoredReviewScope, WarningCode } from "../../review/contract";
import { civilDay, normalizeParty, statementKind } from "../review/allocate";
import { answerQuestion } from "./core/index.js";
import { AssistantProviderError } from "./core/provider.js";

export { AssistantProviderError } from "./core/provider.js";
export { workspaceRunLeaseMs } from "./core/models.js";

type Message = {
  role: "user" | "assistant";
  content: string;
  transactionIds?: readonly string[];
  documentIds?: readonly string[];
};
type Input = { mode: "chat" | "review"; question?: string };
type Bindings = { NVIDIA_API_KEY?: string; NVIDIA_MODEL?: string };
type Profile = {
  id: string; name: string; contactName: string; email: string | null; phone: string | null; revision: number | null;
};
type Link = { lineId: string; fileVersionId: string; amountSen: number | null };
type ScopedEvidence = { allocations: { documentId: string; amountSen: number }[]; candidates: string[] };

const statuses: Record<ProofState, string> = {
  matched: "matched", partly_matched: "partial", missing_proof: "missing",
  no_proof_expected: "notExpected", provisional: "provisional",
};
const warnings: Record<WarningCode, string> = {
  possible_duplicate: "Possible duplicate", amount_mismatch: "Amount mismatch",
  unsigned_voucher: "Unsigned voucher", unusually_large: "Unusually large",
};
const documentTypes: Record<ProofType, string> = {
  sales_invoice: "Sales invoice", delivery_order: "Delivery order", supplier_invoice: "Supplier invoice",
  receipt: "Receipt", bill: "Bill", payment_voucher: "Payment voucher", quotation: "Quotation", other: "Other",
};

function stale() {
  return new AssistantProviderError("stale_workspace", 409, "This review changed. Refresh and try again.");
}

async function scopedEvidence(db: D1Database, scope: StoredReviewScope, revision: number) {
  const args = [scope.ownerId, scope.companyId, scope.period] as const;
  const [profiles, links] = await db.batch([
    db.prepare(`
      SELECT c.company_id AS id, c.name, c.contact_name AS contactName, c.email, c.phone,
        CASE WHEN c.company_id = ?2 THEN coalesce(m.revision, 0) END AS revision
      FROM companies AS c
      LEFT JOIN review_months AS m ON m.owner_id = c.owner_id AND m.company_id = c.company_id
        AND c.company_id = ?2 AND m.period = ?3
      WHERE c.owner_id = ?1 ORDER BY c.company_id
    `).bind(...args),
    db.prepare(`
      WITH active AS (
        SELECT owner_id, company_id, period, statement_generation AS generation
        FROM review_months WHERE owner_id = ?1 AND company_id = ?2 AND period = ?3 AND revision = ?4
      )
      SELECT a.line_id AS lineId, a.file_version_id AS fileVersionId, a.amount_sen AS amountSen
      FROM active JOIN review_evidence_allocations AS a USING (owner_id, company_id, period, generation)
      UNION ALL
      SELECT c.line_id AS lineId, c.file_version_id AS fileVersionId, NULL AS amountSen
      FROM active JOIN review_evidence_candidates AS c USING (owner_id, company_id, period, generation)
      ORDER BY lineId, fileVersionId, amountSen DESC
    `).bind(...args, revision),
  ]);
  return { profiles: profiles.results as Profile[], links: links.results as Link[] };
}

function currentIds<T>(entries: readonly T[], getId: (entry: T) => string, prefix: string) {
  const outbound = new Map<string, string>();
  const original = new Map<string, string>();
  entries.forEach((entry, index) => {
    const id = getId(entry);
    const alias = prefix + (index + 1);
    outbound.set(id, alias);
    original.set(alias, id);
  });
  return { outbound, original };
}

function restoreId(ids: Map<string, string>, alias: string) {
  const id = ids.get(alias);
  if (!id) {
    throw new AssistantProviderError("invalid_provider_response", 502, "The assistant could not verify its response against this review.");
  }
  return id;
}

export async function answerReviewAssistant(
  db: D1Database,
  scope: StoredReviewScope,
  review: ReviewSnapshot,
  messages: readonly Message[],
  input: Input,
  env: Bindings,
  signal?: AbortSignal,
) {
  if (review.companyId !== scope.companyId || review.company.id !== scope.companyId || review.period !== scope.period) throw stale();
  const { profiles, links } = await scopedEvidence(db, scope, review.revision);
  const company = profiles.find(profile => profile.id === scope.companyId);
  if (!company || company.revision !== review.revision) throw stale();
  signal?.throwIfAborted();

  const files = review.files.filter(file => file.kind === "proof" && file.storage === "available");
  const rowIds = currentIds(review.rows, row => row.id, "t");
  const docIds = currentIds(files, file => file.fileVersionId, "d");
  const byLine = new Map<string, ScopedEvidence>();
  for (const link of links) {
    const doc = docIds.outbound.get(link.fileVersionId);
    if (!doc || !rowIds.outbound.has(link.lineId)) continue;
    const entry = byLine.get(link.lineId) ?? { allocations: [], candidates: [] };
    if (link.amountSen === null) entry.candidates.push(doc);
    else entry.allocations.push({ documentId: doc, amountSen: link.amountSen });
    byLine.set(link.lineId, entry);
  }

  const docs = files.map(file => {
    const reading = file.check === "completed" && file.reading?.readability === "readable" ? file.reading : null;
    const amountSen = reading?.totalSen.value ?? null;
    return {
      id: docIds.outbound.get(file.fileVersionId)!,
      file: file.filename, number: file.reading?.documentNumber.value,
      date: reading?.date.value, party: reading?.party.value,
      amount: amountSen === null ? null : amountSen / 100,
      amountSen, type: documentTypes[reading?.type ?? "other"], signed: reading?.approvalSignature.value === true,
      aside: !file.usableForMatching || reading?.type === "quotation",
      confidence: reading ? undefined : "Needs attention",
    };
  });
  const byDocument = new Map(docs.map(doc => [doc.id, doc]));
  const entries = review.rows.map(line => {
    const id = rowIds.outbound.get(line.id)!;
    const { allocations, candidates } = byLine.get(line.id) ?? { allocations: [], candidates: [] };
    const documents = allocations.map(({ documentId }) => ({ id: documentId }));
    return {
      line, id, allocations, candidates, documents,
      partyKey: normalizeParty(line.party || line.description),
      support: new Set([...documents.map(doc => doc.id), ...candidates]
        .filter(id => (byDocument.get(id)?.amountSen ?? 0) > 0 && byDocument.get(id)?.type !== "Quotation")),
    };
  });
  const outgoing = entries.filter(({ line }) => statementKind(line) === "payment");
  const quotations = docs.filter(doc => doc.type === "Quotation" && doc.date && doc.party);
  const rows = entries.map(({ line, id, allocations, candidates, documents, partyKey, support }) => ({
    id, date: line.date, amount: line.amountSen / 100, amountSen: line.amountSen, party: line.party, ref: line.reference,
    status: statuses[line.proofState], open: line.reviewCategory !== null, reviewCategory: line.reviewCategory,
    flags: line.warnings.map(({ code }) => [warnings[code]]),
    allocations, documents, candidateDocumentIds: candidates,
    relatedTransactionIds: line.warnings.some(warning => warning.code === "possible_duplicate")
      ? outgoing.filter(peer => peer.id !== id && partyKey && peer.partyKey === partyKey
        && peer.line.amountSen === line.amountSen && Math.abs(civilDay(line.date) - civilDay(peer.line.date)) <= 3
        && [...support].filter(doc => peer.support.has(doc)).length === 1).map(peer => peer.id)
      : [],
    quotationIds: quotations.filter(doc => partyKey && normalizeParty(doc.party!) === partyKey
      && doc.amountSen === Math.abs(line.amountSen)
      && civilDay(line.date) - civilDay(doc.date!) >= -3 && civilDay(line.date) - civilDay(doc.date!) <= 60)
      .map(doc => doc.id),
  }));

  const mapIds = (ids: readonly string[] | undefined, aliases: Map<string, string>) =>
    (ids ?? []).flatMap(id => aliases.has(id) ? [aliases.get(id)!] : []);
  const turns = messages.map(message => ({
    role: message.role, content: message.content,
    transactionIds: mapIds(message.transactionIds, rowIds.outbound),
    documentIds: mapIds(message.documentIds, docIds.outbound),
  }));

  const snapshot = {
    company, companies: profiles, period: scope.period, revision: review.revision, selection: scope.companyId,
    rows, docs, messages: turns, signed: review.signedAt !== null,
    approved: false, reviewUi: true, sampleAvailable: review.allowedActions.loadSample,
    draftAvailable: review.draftAvailable, canEditDraft: review.allowedActions.editDraft,
    privateTerms: [
      ...profiles.flatMap(profile => [profile.id, profile.contactName, profile.email, profile.phone]),
      scope.ownerId, review.statement?.filename, review.statement?.fileVersionId,
      ...review.rows.map(row => row.id),
      ...files.flatMap(file => [file.fileVersionId, file.slotId, ...file.previousVersionIds]),
    ],
  };
  const result = await answerQuestion(snapshot, {
    ...input, companyId: scope.companyId, period: scope.period, revision: review.revision, selection: scope.companyId,
  }, env, signal);
  return {
    ...result,
    transactionIds: result.transactionIds.map(id => restoreId(rowIds.original, id)),
    documentIds: result.documentIds.map(id => restoreId(docIds.original, id)),
    draftItems: result.draftItems.map((item: { id: string; text: string }) => ({ id: restoreId(rowIds.original, item.id), text: item.text })),
  };
}
