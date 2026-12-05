import type {
  DraftEmailPreview, DraftItem, DraftItemInput, DraftSaveRequest, QueueCategory, ReviewDraft,
  ReviewResult, StoredReviewScope,
} from "../../review/contract";
import {
  draftQuestionIssue, requestCategories, requestCategoryOrder, requestTransaction,
} from "../../review/request-text";
import { operationFingerprint, publishReviewMutation, readReviewOperation, reviewFailure } from "./guard";

const whereScope = "owner_id = ?1 AND company_id = ?2 AND period = ?3";
const scopeArgs = (scope: StoredReviewScope) => [scope.ownerId, scope.companyId, scope.period] as const;
const footer = "Please use your usual document upload page. We will never ask for passwords, OTPs, bank logins or payments.";
const assistantActivity = "Applied assistant questions to the client request.";

type DraftLine = {
  lineId: string;
  date: string;
  amountSen: number;
  party: string;
  category: QueueCategory | null;
  saved: DraftItem | null;
  savedOrdinal: number | null;
};
type DraftState = {
  companyName: string;
  email: string | null;
  contact: string;
  revision: number;
  generation: string | null;
  signedAt: string | null;
  version: number;
  lines: DraftLine[];
};
type DraftRecord = Omit<DraftState, "lines"> & Omit<DraftLine, "saved" | "lineId" | "date" | "amountSen" | "party"> & {
  lineId: string | null;
  date: string | null;
  amountSen: number | null;
  party: string | null;
  savedQuestion: string | null;
  savedParty: string | null;
  savedDate: string | null;
  savedAmount: number | null;
  savedCategory: QueueCategory | null;
};

async function readDraftState(db: D1Database, scope: StoredReviewScope): Promise<DraftState | null> {
  const rows = await db.prepare(`
    SELECT c.name AS companyName, c.email, c.contact_name AS contact,
      coalesce(m.revision, 0) AS revision, m.statement_generation AS generation, m.signed_at AS signedAt,
      coalesce(d.version, 0) AS version, b.line_id AS lineId, b.date,
      b.money_in_sen - b.money_out_sen AS amountSen, b.description AS party, b.review_category AS category,
      i.ordinal AS savedOrdinal, i.question AS savedQuestion, i.party AS savedParty,
      i.date AS savedDate, i.amount_sen AS savedAmount, i.review_category AS savedCategory
    FROM companies AS c
    LEFT JOIN review_months AS m ON m.owner_id = c.owner_id AND m.company_id = c.company_id AND m.period = ?3
    LEFT JOIN review_bank_lines AS b ON b.owner_id = m.owner_id AND b.company_id = m.company_id
      AND b.period = m.period AND b.generation = m.statement_generation
    LEFT JOIN review_drafts AS d ON d.owner_id = m.owner_id AND d.company_id = m.company_id
      AND d.period = m.period AND d.generation = m.statement_generation
    LEFT JOIN review_draft_items AS i ON i.owner_id = d.owner_id AND i.company_id = d.company_id
      AND i.period = d.period AND i.generation = d.generation AND i.line_id = b.line_id
    WHERE c.owner_id = ?1 AND c.company_id = ?2
  `).bind(...scopeArgs(scope)).all<DraftRecord>();
  const first = rows.results[0];
  if (!first) return null;
  const { companyName, email, contact, revision, generation, signedAt, version } = first;
  return {
    companyName, email, contact, revision, generation, signedAt, version,
    lines: rows.results.flatMap((row) => row.lineId === null || row.date === null
      || row.amountSen === null || row.party === null ? [] : [{
      lineId: row.lineId, date: row.date, amountSen: row.amountSen, party: row.party,
      category: row.category, savedOrdinal: row.savedOrdinal,
      saved: row.savedQuestion !== null && row.savedDate !== null && row.savedAmount !== null
        && row.savedParty !== null && row.savedCategory !== null ? {
          lineId: row.lineId, question: row.savedQuestion, date: row.savedDate, amountSen: row.savedAmount,
          party: row.savedParty, reviewCategory: row.category ?? row.savedCategory,
          state: row.category === null ? "already_resolved" : "open",
        } : null,
    }]),
  };
}

function asDraft(state: DraftState): ReviewDraft {
  const items = state.lines
    .filter((line): line is DraftLine & { savedOrdinal: number; saved: DraftItem } =>
      line.savedOrdinal !== null && line.saved !== null)
    .sort((left, right) => left.savedOrdinal - right.savedOrdinal)
    .map(({ saved }) => saved);
  return { revision: state.revision, version: state.version, status: "not_sent", items };
}

const missing = () => reviewFailure("NOT_FOUND", "The requested review was not found.");
const keyConflict = () => reviewFailure("IDEMPOTENCY_CONFLICT", "This draft operation key is already in use.");

function validateItems(state: DraftState, input: readonly DraftItemInput[], emailPreview = false): ReviewResult<DraftItem[]> {
  const lines = new Map(state.lines.map((line) => [line.lineId, line]));
  const included = new Set<string>();
  const items: DraftItem[] = [];
  for (const { lineId, question } of input) {
    const line = lines.get(lineId);
    if (!line || included.has(lineId) || (!emailPreview && !line.category && !line.saved)) {
      return reviewFailure("INVALID_DRAFT", "Choose each outstanding transaction once.", { lineId });
    }
    const issue = draftQuestionIssue(question);
    if (issue) return reviewFailure("INVALID_DRAFT", issue, { lineId, field: "question" });
    included.add(lineId);
    if (line.category !== null) {
      items.push({
        lineId, question: question.trim(), date: line.date, amountSen: line.amountSen, party: line.party,
        reviewCategory: line.category, state: "open",
      });
    } else if (line.saved) {
      items.push(line.saved);
    }
  }
  return { ok: true, data: items };
}

function persistDraft(db: D1Database, scope: StoredReviewScope, generation: string, items: DraftItem[]) {
  const args = scopeArgs(scope);
  return [
    db.prepare(`
      INSERT INTO review_drafts (owner_id, company_id, period, generation, version)
      VALUES (?1, ?2, ?3, ?4, 1)
      ON CONFLICT (owner_id, company_id, period, generation) DO UPDATE SET version = version + 1
    `).bind(...args, generation),
    db.prepare(`DELETE FROM review_draft_items WHERE ${whereScope} AND generation = ?4`).bind(...args, generation),
    db.prepare(`
      INSERT INTO review_draft_items
        (owner_id, company_id, period, generation, line_id, ordinal, question, date, amount_sen, party, review_category)
      SELECT ?1, ?2, ?3, ?4, value->>'lineId', key, value->>'question', value->>'date',
        value->>'amountSen', value->>'party', value->>'reviewCategory'
      FROM json_each(?5)
    `).bind(...args, generation, JSON.stringify(items)),
  ];
}

export async function readReviewDraft(db: D1Database, scope: StoredReviewScope): Promise<ReviewResult<ReviewDraft>> {
  const state = await readDraftState(db, scope);
  return state ? { ok: true, data: asDraft(state) } : missing();
}

export async function saveReviewDraft(
  db: D1Database, scope: StoredReviewScope, input: DraftSaveRequest, idempotencyKey: string,
): Promise<ReviewResult<ReviewDraft>> {
  if (!/^[A-Za-z0-9._~-]{1,160}$/.test(idempotencyKey)) return reviewFailure("BAD_REQUEST", "Supply a valid Idempotency-Key.");
  const payloadFingerprint = await operationFingerprint(input);
  async function receipt(activity?: string) {
    const draft = await readReviewDraft(db, scope);
    return draft.ok && activity === assistantActivity
      ? { ok: true as const, data: { ...draft.data, activity } } : draft;
  }
  async function replay() {
    const prior = await readReviewOperation(db, scope, idempotencyKey);
    if (!prior) return null;
    if (prior.kind !== "draft" || prior.payloadFingerprint !== payloadFingerprint || prior.state !== "applied") return keyConflict();
    const activity = prior.result && "activity" in prior.result ? prior.result.activity : undefined;
    return receipt(activity === assistantActivity ? activity : undefined);
  }
  const prior = await replay();
  if (prior) return prior;
  const state = await readDraftState(db, scope);
  if (!state) return missing();
  if (state.revision !== input.expectedRevision) {
    return await replay() ?? reviewFailure("STALE_REVISION", "The review changed. Refresh before saving this draft.");
  }
  if (state.signedAt) return reviewFailure("MONTH_LOCKED", "This month has been signed off.");
  if (!state.generation) return reviewFailure("INVALID_DRAFT", "Add a statement before saving a client request.");
  const items = validateItems(state, input.items);
  if (!items.ok) return items;
  const includedFromAssistant = new Set(input.assistantLineIds ?? []);
  const alreadySaved = new Set(state.lines.filter((line) => line.saved).map((line) => line.lineId));
  const activity = items.data.some(({ lineId }) => includedFromAssistant.has(lineId) && !alreadySaved.has(lineId))
    ? assistantActivity : undefined;

  const saved = await publishReviewMutation(db, scope, {
    expectedRevision: input.expectedRevision,
    expectedGeneration: state.generation,
    statements: persistDraft(db, scope, state.generation, items.data),
    operation: { idempotencyKey, payloadFingerprint, kind: "draft", result: { version: state.version + 1, ...(activity && { activity }) } },
  });
  if (!saved.ok) return saved;
  return receipt(saved.data.activity);
}

const periodFormatter = new Intl.DateTimeFormat("en-MY", { month: "long", year: "numeric", timeZone: "UTC" });

export async function previewReviewDraftEmail(
  db: D1Database, scope: StoredReviewScope, input: DraftItemInput[],
): Promise<ReviewResult<DraftEmailPreview>> {
  const state = await readDraftState(db, scope);
  if (!state) return missing();
  const items = validateItems(state, input, true);
  if (!items.ok) return items;
  const outstanding = items.data.filter(({ state }) => state === "open");
  const period = periodFormatter.format(new Date(`${scope.period}-01T00:00:00Z`));
  const to = state.email?.trim() ?? "";
  const subject = `${state.companyName} — ${period} transaction queries`;
  if (!outstanding.length) return { ok: true, data: { to, subject, body: "", outstandingCount: 0 } };

  const greeting = `Hi ${state.contact}, could you help with these ${period} transactions?`;
  const groups = requestCategoryOrder.flatMap((category) => {
    const questions = outstanding.filter((item) => item.reviewCategory === category);
    if (!questions.length) return [];
    const lines = questions.map((item) => {
      const identifier = requestTransaction(item);
      return item.question.includes(identifier) ? `• ${item.question}` : `• ${identifier}\n  ${item.question}`;
    });
    return [[requestCategories[category], ...lines].join("\n")];
  });
  return {
    ok: true,
    data: { to, subject, body: [greeting, ...groups, footer].join("\n\n"), outstandingCount: outstanding.length },
  };
}
