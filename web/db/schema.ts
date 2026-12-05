import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, primaryKey, sqliteTable, text, uniqueIndex, type AnySQLiteColumn, type SQLiteTableExtraConfigValue } from "drizzle-orm/sqlite-core";

import {
  accountingCategories, proofTypes, type ProofReading, type ReviewError,
} from "../src/review/contract";

const periodPattern = "[0-9][0-9][0-9][0-9]-[0-9][0-9]";

export const companies = sqliteTable("companies", {
  ownerId: text("owner_id").notNull(),
  companyId: text("company_id").notNull(),
  name: text("name").notNull(),
  contactName: text("contact_name").notNull(),
  email: text("email"),
  phone: text("phone"),
  version: integer("version").notNull().default(1),
  createdAt: text("created_at").notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
}, (table) => [
  primaryKey({ columns: [table.ownerId, table.companyId] }),
  check("companies_positive_version", sql`typeof(${table.version}) = 'integer' AND ${table.version} > 0`),
]);

export const workspaceSelections = sqliteTable("workspace_selections", {
  ownerId: text("owner_id").primaryKey().notNull(),
  companyId: text("company_id").notNull(),
  period: text("period").notNull(),
}, (table) => [
  foreignKey({
    columns: [table.ownerId, table.companyId],
    foreignColumns: [companies.ownerId, companies.companyId],
  }),
  check("workspace_selections_valid_period", sql`
    ${table.period} GLOB '${sql.raw(periodPattern)}'
    AND length(CAST(${table.period} AS BLOB)) = 7
    AND substr(${table.period}, 6, 2) BETWEEN '01' AND '12'
  `),
]);

export const companyMonthSummaries = sqliteTable("company_month_summaries", {
  ownerId: text("owner_id").notNull(),
  companyId: text("company_id").notNull(),
  period: text("period").notNull(),
  transactionCount: integer("transaction_count").notNull(),
  supportingDocumentCount: integer("supporting_document_count").notNull(),
}, (table) => [
  primaryKey({ columns: [table.ownerId, table.companyId, table.period] }),
  foreignKey({
    columns: [table.ownerId, table.companyId],
    foreignColumns: [companies.ownerId, companies.companyId],
  }),
  check("company_month_summaries_valid_period", sql`
    ${table.period} GLOB '${sql.raw(periodPattern)}'
    AND length(CAST(${table.period} AS BLOB)) = 7
    AND substr(${table.period}, 6, 2) BETWEEN '01' AND '12'
  `),
  check("company_month_summaries_valid_transaction_count", sql`
    typeof(${table.transactionCount}) = 'integer' AND ${table.transactionCount} >= 0
  `),
  check("company_month_summaries_valid_supporting_document_count", sql`
    typeof(${table.supportingDocumentCount}) = 'integer' AND ${table.supportingDocumentCount} >= 0
  `),
]);

export const kinoSessions = sqliteTable("kino_sessions", {
  tokenHash: text("token_hash").primaryKey().notNull(),
  credentialHash: text("credential_hash").notNull(),
  expiresAt: integer("expires_at").notNull(),
}, (table) => [
  index("kino_sessions_expiry").on(table.expiresAt),
]);

export const kinoLoginAttempts = sqliteTable("kino_login_attempts", {
  windowStart: integer("window_start").notNull(),
  clientHash: text("client_hash").notNull(),
  attempts: integer("attempts").notNull(),
}, (table) => [
  primaryKey({ columns: [table.windowStart, table.clientHash] }),
]);

const reviewScopeColumns = () => ({
  ownerId: text("owner_id").notNull(),
  companyId: text("company_id").notNull(),
  period: text("period").notNull(),
});

type ScopeColumnSet = { ownerId: AnySQLiteColumn; companyId: AnySQLiteColumn; period: AnySQLiteColumn };

function scopeOf(table: ScopeColumnSet) {
  return [table.ownerId, table.companyId, table.period] as const;
}

function integerAtLeast(column: AnySQLiteColumn, minimum: number) {
  return sql`typeof(${column}) = 'integer' AND ${column} >= ${sql.raw(String(minimum))}`;
}

function oneOf(column: AnySQLiteColumn, values: readonly string[]) {
  const literals = values.map((value) => sql`'${sql.raw(value.replaceAll("'", "''"))}'`);
  return sql`${column} IN (${sql.join(literals, sql`, `)})`;
}

type ProofConfidence = Record<
  keyof Omit<ProofReading, "type" | "readability">,
  number
>;

const fileKinds = ["statement", "proof"] as const;
const operationKinds = ["statement", "proof", "sample", "batch", "confirm", "cancel", "retry", "link", "decision", "draft", "sign_off", "advance"] as const;
const operationStates = ["reserved", "staged", "validating", "awaiting_confirmation", "applied", "cancelled", "failed"] as const;
const jobKinds = ["parse", "extract", "recompute"] as const;
const jobStates = ["queued", "running", "completed", "failed"] as const;
const evidenceStates = ["matched", "partly_matched", "missing_proof", "no_proof_expected", "provisional"] as const;
const queueCategories = ["missing_proof", "flagged", "payment_purpose"] as const;
const warningCodes = ["possible_duplicate", "amount_mismatch", "unsigned_voucher", "unusually_large"] as const;
const decisionActions = ["resolve", "dismiss", "assume"] as const;
const statementSources = ["csv", "pdf"] as const;
const timestamp = sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;

export const reviewMonths = sqliteTable("review_months", {
  ...reviewScopeColumns(),
  revision: integer("revision").notNull().default(0),
  statementGeneration: text("statement_generation"),
  statementFileVersionId: text("statement_file_version_id"),
  statementSource: text("statement_source", { enum: statementSources }),
  openingBalanceSen: integer("opening_balance_sen"),
  closingBalanceSen: integer("closing_balance_sen"),
  signedAt: text("signed_at"),
  signedBy: text("signed_by"),
}, (table): SQLiteTableExtraConfigValue[] => [
  primaryKey({ columns: [...scopeOf(table)] }),
  foreignKey({
    columns: [table.ownerId, table.companyId],
    foreignColumns: [companies.ownerId, companies.companyId],
  }),
  foreignKey({
    columns: [...scopeOf(table), table.statementGeneration, table.statementFileVersionId],
    foreignColumns: [...scopeOf(reviewStatementGenerations), reviewStatementGenerations.generation, reviewStatementGenerations.fileVersionId],
  }),
  check("review_months_valid_period", sql`
    ${table.period} GLOB '${sql.raw(periodPattern)}'
    AND length(CAST(${table.period} AS BLOB)) = 7
    AND substr(${table.period}, 1, 4) <> '0000'
    AND substr(${table.period}, 6, 2) BETWEEN '01' AND '12'
  `),
  check("review_months_valid_revision", integerAtLeast(table.revision, 0)),
  check("review_months_complete_statement", sql`
    (${table.statementGeneration} IS NULL AND ${table.statementFileVersionId} IS NULL
      AND ${table.statementSource} IS NULL AND ${table.openingBalanceSen} IS NULL AND ${table.closingBalanceSen} IS NULL)
    OR (${table.statementGeneration} IS NOT NULL AND ${table.statementFileVersionId} IS NOT NULL
      AND ${table.statementSource} IS NOT NULL AND ${oneOf(table.statementSource, statementSources)}
      AND typeof(${table.openingBalanceSen}) = 'integer' AND typeof(${table.closingBalanceSen}) = 'integer')
  `),
  check("review_months_complete_signature", sql`
    (${table.signedAt} IS NULL AND ${table.signedBy} IS NULL)
    OR (${table.signedAt} IS NOT NULL AND ${table.signedBy} IS NOT NULL AND ${table.statementGeneration} IS NOT NULL)
  `),
]);

export const reviewFileVersions = sqliteTable("review_file_versions", {
  ...reviewScopeColumns(),
  fileVersionId: text("file_version_id").notNull(),
  kind: text("kind", { enum: fileKinds }).notNull(),
  slotId: text("slot_id").notNull(),
  version: integer("version").notNull(),
  filename: text("filename").notNull(),
  contentType: text("content_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  digest: text("digest").notNull(),
  objectKey: text("object_key").notNull(),
  storage: text("storage", { enum: ["staged", "available"] }).notNull(),
  predecessorId: text("predecessor_id"),
  current: integer("current", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull().default(timestamp),
}, (table) => [
  primaryKey({ columns: [...scopeOf(table), table.fileVersionId] }),
  foreignKey({ columns: [...scopeOf(table)], foreignColumns: [...scopeOf(reviewMonths)] }),
  foreignKey({
    columns: [...scopeOf(table), table.slotId, table.kind, table.predecessorId],
    foreignColumns: [...scopeOf(table), table.slotId, table.kind, table.fileVersionId],
  }),
  uniqueIndex("review_files_object_key").on(table.objectKey),
  uniqueIndex("review_files_slot_kind_version_id").on(...scopeOf(table), table.slotId, table.kind, table.fileVersionId),
  uniqueIndex("review_files_kind_version_id").on(...scopeOf(table), table.kind, table.fileVersionId),
  uniqueIndex("review_files_slot_version").on(...scopeOf(table), table.slotId, table.version),
  uniqueIndex("review_files_current_slot").on(...scopeOf(table), table.slotId).where(sql`${table.current} = 1`),
  index("review_files_current_digest").on(...scopeOf(table), table.kind, table.current, table.digest),
  check("review_files_valid_kind", oneOf(table.kind, fileKinds)),
  check("review_files_valid_version", integerAtLeast(table.version, 1)),
  check("review_files_valid_size", integerAtLeast(table.sizeBytes, 0)),
  check("review_files_valid_digest", sql`length(${table.digest}) = 64 AND ${table.digest} NOT GLOB '*[^0-9a-f]*'`),
  check("review_files_valid_storage", oneOf(table.storage, ["staged", "available"])),
  check("review_files_valid_current", sql`${table.current} IN (0, 1) AND (${table.current} = 0 OR ${table.storage} = 'available')`),
  check("review_files_valid_predecessor", sql`
    (${table.version} = 1 AND ${table.predecessorId} IS NULL)
    OR (${table.version} > 1 AND ${table.predecessorId} IS NOT NULL AND ${table.predecessorId} <> ${table.fileVersionId})
  `),
]);

export const reviewStatementGenerations = sqliteTable("review_statement_generations", {
  ...reviewScopeColumns(),
  generation: text("generation").notNull(),
  fileVersionId: text("file_version_id").notNull(),
  fileKind: text("file_kind").notNull().default("statement"),
  createdAt: text("created_at").notNull().default(timestamp),
}, (table): SQLiteTableExtraConfigValue[] => [
  primaryKey({ columns: [...scopeOf(table), table.generation] }),
  foreignKey({ columns: [...scopeOf(table)], foreignColumns: [...scopeOf(reviewMonths)] }),
  foreignKey({
    columns: [...scopeOf(table), table.fileKind, table.fileVersionId],
    foreignColumns: [...scopeOf(reviewFileVersions), reviewFileVersions.kind, reviewFileVersions.fileVersionId],
  }),
  uniqueIndex("review_generations_statement").on(...scopeOf(table), table.generation, table.fileVersionId),
  check("review_generations_statement_kind", sql`${table.fileKind} = 'statement'`),
]);

export const reviewUploadOperations = sqliteTable("review_upload_operations", {
  ...reviewScopeColumns(),
  operationId: text("operation_id").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  payloadFingerprint: text("payload_fingerprint").notNull(),
  kind: text("kind", { enum: operationKinds }).notNull(),
  targetSlotId: text("target_slot_id"),
  expectedPredecessorId: text("expected_predecessor_id"),
  expectedGeneration: text("expected_generation"),
  batchId: text("batch_id"),
  itemId: text("item_id"),
  stagedObjectId: text("staged_object_id"),
  state: text("state", { enum: operationStates }).notNull(),
  result: text("result", { mode: "json" }).$type<object>(),
  error: text("error", { mode: "json" }).$type<ReviewError>(),
  expiresAt: text("expires_at"),
  createdAt: text("created_at").notNull().default(timestamp),
  updatedAt: text("updated_at").notNull().default(timestamp),
}, (table) => [
  primaryKey({ columns: [...scopeOf(table), table.operationId] }),
  foreignKey({ columns: [...scopeOf(table)], foreignColumns: [...scopeOf(reviewMonths)] }),
  foreignKey({
    columns: [...scopeOf(table), table.expectedPredecessorId],
    foreignColumns: [...scopeOf(reviewFileVersions), reviewFileVersions.fileVersionId],
  }),
  foreignKey({
    columns: [...scopeOf(table), table.expectedGeneration],
    foreignColumns: [...scopeOf(reviewStatementGenerations), reviewStatementGenerations.generation],
  }),
  uniqueIndex("review_operations_idempotency").on(...scopeOf(table), table.idempotencyKey),
  uniqueIndex("review_operations_batch_item").on(...scopeOf(table), table.batchId, table.itemId),
  index("review_operations_reservations").on(...scopeOf(table), table.kind, table.state, table.expiresAt, table.targetSlotId),
  check("review_operations_valid_kind", oneOf(table.kind, operationKinds)),
  check("review_operations_valid_state", oneOf(table.state, operationStates)),
]);

export const reviewBankLines = sqliteTable("review_bank_lines", {
  ...reviewScopeColumns(),
  generation: text("generation").notNull(),
  lineId: text("line_id").notNull(),
  ordinal: integer("ordinal").notNull(),
  date: text("date").notNull(),
  description: text("description").notNull(),
  reference: text("reference").notNull(),
  moneyOutSen: integer("money_out_sen").notNull(),
  moneyInSen: integer("money_in_sen").notNull(),
  balanceSen: integer("balance_sen").notNull(),
  partyKey: text("party_key"),
  category: text("category", { enum: accountingCategories }).notNull().default("Other"),
  proofState: text("proof_state", { enum: evidenceStates }).notNull().default("provisional"),
  proofReasons: text("proof_reasons", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
  reviewCategory: text("review_category", { enum: queueCategories }),
  linkMode: text("link_mode", { enum: ["auto", "manual"] }).notNull().default("auto"),
  note: text("note"),
}, (table) => [
  primaryKey({ columns: [...scopeOf(table), table.generation, table.lineId] }),
  foreignKey({
    columns: [...scopeOf(table), table.generation],
    foreignColumns: [...scopeOf(reviewStatementGenerations), reviewStatementGenerations.generation],
  }),
  uniqueIndex("review_lines_source_order").on(...scopeOf(table), table.generation, table.ordinal),
  index("review_lines_queue_order").on(...scopeOf(table), table.generation, table.reviewCategory, table.date, table.ordinal),
  check("review_lines_valid_ordinal", integerAtLeast(table.ordinal, 0)),
  check("review_lines_valid_amounts", sql`
    ${integerAtLeast(table.moneyOutSen, 0)} AND ${integerAtLeast(table.moneyInSen, 0)}
    AND ((${table.moneyOutSen} > 0 AND ${table.moneyInSen} = 0) OR (${table.moneyInSen} > 0 AND ${table.moneyOutSen} = 0))
    AND typeof(${table.balanceSen}) = 'integer'
  `),
  check("review_lines_valid_category", oneOf(table.category, accountingCategories)),
  check("review_lines_valid_proof_state", oneOf(table.proofState, evidenceStates)),
  check("review_lines_valid_queue_category", oneOf(table.reviewCategory, queueCategories)),
  check("review_lines_valid_link_mode", oneOf(table.linkMode, ["auto", "manual"])),
]);

export const reviewProofReadings = sqliteTable("review_proof_readings", {
  ...reviewScopeColumns(),
  fileVersionId: text("file_version_id").notNull(),
  fileKind: text("file_kind").notNull().default("proof"),
  readingRevision: integer("reading_revision").notNull(),
  type: text("type", { enum: proofTypes }).notNull(),
  date: text("date"),
  totalSen: integer("total_sen"),
  party: text("party"),
  documentNumber: text("document_number"),
  approvalSignature: integer("approval_signature", { mode: "boolean" }),
  confidence: text("confidence", { mode: "json" }).$type<ProofConfidence>().notNull(),
  rawFields: text("raw_fields", { mode: "json" }).$type<Record<string, string>>(),
  readability: text("readability", { enum: ["readable", "unreadable"] }).notNull(),
  usableForMatching: integer("usable_for_matching", { mode: "boolean" }).notNull(),
  reason: text("reason"),
  modelVersion: text("model_version").notNull(),
  promptVersion: text("prompt_version").notNull(),
  schemaVersion: text("schema_version").notNull(),
}, (table) => [
  primaryKey({ columns: [...scopeOf(table), table.fileVersionId, table.readingRevision] }),
  foreignKey({
    columns: [...scopeOf(table), table.fileKind, table.fileVersionId],
    foreignColumns: [...scopeOf(reviewFileVersions), reviewFileVersions.kind, reviewFileVersions.fileVersionId],
  }),
  check("review_readings_proof_kind", sql`${table.fileKind} = 'proof'`),
  check("review_readings_valid_revision", integerAtLeast(table.readingRevision, 0)),
  check("review_readings_valid_type", oneOf(table.type, proofTypes)),
  check("review_readings_valid_total", sql`${table.totalSen} IS NULL OR typeof(${table.totalSen}) = 'integer'`),
  check("review_readings_valid_signature", sql`${table.approvalSignature} IN (0, 1)`),
  check("review_readings_valid_readability", oneOf(table.readability, ["readable", "unreadable"])),
  check("review_readings_valid_usability", sql`
    ${table.usableForMatching} IN (0, 1) AND (${table.usableForMatching} = 0 OR ${table.readability} = 'readable')
  `),
]);

export const reviewCheckJobs = sqliteTable("review_check_jobs", {
  ...reviewScopeColumns(),
  jobId: text("job_id").notNull(),
  kind: text("kind", { enum: jobKinds }).notNull(),
  inputRevision: integer("input_revision").notNull(),
  inputGeneration: text("input_generation"),
  fileVersionId: text("file_version_id"),
  status: text("status", { enum: jobStates }).notNull().default("queued"),
  attempt: integer("attempt").notNull().default(0),
  leaseToken: text("lease_token"),
  leaseExpiresAt: text("lease_expires_at"),
  lastError: text("last_error", { mode: "json" }).$type<ReviewError>(),
  createdAt: text("created_at").notNull().default(timestamp),
  updatedAt: text("updated_at").notNull().default(timestamp),
}, (table) => [
  primaryKey({ columns: [...scopeOf(table), table.jobId] }),
  foreignKey({ columns: [...scopeOf(table)], foreignColumns: [...scopeOf(reviewMonths)] }),
  foreignKey({
    columns: [...scopeOf(table), table.inputGeneration],
    foreignColumns: [...scopeOf(reviewStatementGenerations), reviewStatementGenerations.generation],
  }),
  foreignKey({
    columns: [...scopeOf(table), table.fileVersionId],
    foreignColumns: [...scopeOf(reviewFileVersions), reviewFileVersions.fileVersionId],
  }),
  uniqueIndex("review_jobs_file_input").on(...scopeOf(table), table.kind, table.fileVersionId, table.inputRevision)
    .where(sql`${table.fileVersionId} IS NOT NULL`),
  uniqueIndex("review_jobs_generation_input").on(...scopeOf(table), table.kind, table.inputGeneration, table.inputRevision)
    .where(sql`${table.fileVersionId} IS NULL`),
  index("review_jobs_claimable").on(...scopeOf(table), table.status, table.leaseExpiresAt, table.createdAt),
  check("review_jobs_valid_kind", oneOf(table.kind, jobKinds)),
  check("review_jobs_valid_status", oneOf(table.status, jobStates)),
  check("review_jobs_valid_revision", integerAtLeast(table.inputRevision, 0)),
  check("review_jobs_valid_attempt", integerAtLeast(table.attempt, 0)),
  check("review_jobs_valid_input", sql`
    (${table.kind} IN ('parse', 'extract') AND ${table.fileVersionId} IS NOT NULL)
    OR (${table.kind} = 'recompute' AND ${table.fileVersionId} IS NULL AND ${table.inputGeneration} IS NOT NULL)
  `),
  check("review_jobs_valid_lease", sql`
    (${table.status} = 'running' AND ${table.leaseToken} IS NOT NULL AND ${table.leaseExpiresAt} IS NOT NULL)
    OR (${table.status} <> 'running' AND ${table.leaseToken} IS NULL AND ${table.leaseExpiresAt} IS NULL)
  `),
]);

const reviewLineColumns = () => ({
  ...reviewScopeColumns(),
  generation: text("generation").notNull(),
  lineId: text("line_id").notNull(),
});

const proofLinkColumns = () => ({
  ...reviewLineColumns(),
  fileVersionId: text("file_version_id").notNull(),
  fileKind: text("file_kind").notNull().default("proof"),
});

function lineKey(table: ScopeColumnSet & { generation: AnySQLiteColumn; lineId: AnySQLiteColumn }) {
  return [...scopeOf(table), table.generation, table.lineId] as const;
}

export const reviewEvidenceAllocations = sqliteTable("review_evidence_allocations", {
  ...proofLinkColumns(),
  amountSen: integer("amount_sen").notNull(),
  origin: text("origin", { enum: ["auto", "manual"] }).notNull(),
}, (table) => [
  primaryKey({ columns: [...lineKey(table), table.fileVersionId] }),
  foreignKey({ columns: [...lineKey(table)], foreignColumns: [...lineKey(reviewBankLines)] }),
  foreignKey({
    columns: [...scopeOf(table), table.fileKind, table.fileVersionId],
    foreignColumns: [...scopeOf(reviewFileVersions), reviewFileVersions.kind, reviewFileVersions.fileVersionId],
  }),
  index("review_allocations_proof_amount").on(...scopeOf(table), table.generation, table.fileVersionId),
  check("review_allocations_proof_kind", sql`${table.fileKind} = 'proof'`),
  check("review_allocations_valid_amount", integerAtLeast(table.amountSen, 1)),
  check("review_allocations_valid_origin", oneOf(table.origin, ["auto", "manual"])),
]);

export const reviewEvidenceCandidates = sqliteTable("review_evidence_candidates", {
  ...proofLinkColumns(),
  reason: text("reason").notNull(),
}, (table) => [
  primaryKey({ columns: [...lineKey(table), table.fileVersionId] }),
  foreignKey({ columns: [...lineKey(table)], foreignColumns: [...lineKey(reviewBankLines)] }),
  foreignKey({
    columns: [...scopeOf(table), table.fileKind, table.fileVersionId],
    foreignColumns: [...scopeOf(reviewFileVersions), reviewFileVersions.kind, reviewFileVersions.fileVersionId],
  }),
  check("review_candidates_proof_kind", sql`${table.fileKind} = 'proof'`),
]);

export const reviewWarnings = sqliteTable("review_warnings", {
  ...reviewLineColumns(),
  code: text("code", { enum: warningCodes }).notNull(),
  reason: text("reason").notNull(),
  inputBasis: text("input_basis", { mode: "json" }).$type<object>().notNull(),
}, (table) => [
  primaryKey({ columns: [...lineKey(table), table.code] }),
  foreignKey({ columns: [...lineKey(table)], foreignColumns: [...lineKey(reviewBankLines)] }),
  check("review_warnings_valid_code", oneOf(table.code, warningCodes)),
]);

export const reviewDecisions = sqliteTable("review_decisions", {
  ...reviewLineColumns(),
  decisionId: text("decision_id").notNull(),
  action: text("action", { enum: decisionActions }).notNull(),
  verificationReference: text("verification_reference"),
  note: text("note"),
  assumption: text("assumption"),
  category: text("category", { enum: accountingCategories }).notNull(),
  actor: text("actor").notNull(),
  decidedAt: text("decided_at").notNull().default(timestamp),
  basisFingerprint: text("basis_fingerprint").notNull(),
  inputBasis: text("input_basis", { mode: "json" }).$type<object>().notNull(),
  supersededAt: text("superseded_at"),
}, (table) => [
  primaryKey({ columns: [...lineKey(table), table.decisionId] }),
  foreignKey({ columns: [...lineKey(table)], foreignColumns: [...lineKey(reviewBankLines)] }),
  uniqueIndex("review_decisions_active").on(...lineKey(table)).where(sql`${table.supersededAt} IS NULL`),
  check("review_decisions_valid_action", oneOf(table.action, decisionActions)),
  check("review_decisions_valid_category", oneOf(table.category, accountingCategories)),
  check("review_decisions_recorded_reason", sql`
    length(trim(coalesce(${table.note}, ''))) > 0
    OR (${table.action} = 'resolve' AND length(trim(coalesce(${table.verificationReference}, ''))) > 0)
  `),
]);

export const reviewDrafts = sqliteTable("review_drafts", {
  ...reviewScopeColumns(),
  generation: text("generation").notNull(),
  version: integer("version").notNull(),
  status: text("status", { enum: ["not_sent"] }).notNull().default("not_sent"),
}, (table) => [
  primaryKey({ columns: [...scopeOf(table), table.generation] }),
  foreignKey({
    columns: [...scopeOf(table), table.generation],
    foreignColumns: [...scopeOf(reviewStatementGenerations), reviewStatementGenerations.generation],
  }),
  check("review_drafts_valid_version", integerAtLeast(table.version, 1)),
  check("review_drafts_valid_status", sql`${table.status} = 'not_sent'`),
]);

export const reviewDraftItems = sqliteTable("review_draft_items", {
  ...reviewLineColumns(),
  ordinal: integer("ordinal").notNull(),
  question: text("question").notNull(),
  date: text("date").notNull(),
  amountSen: integer("amount_sen").notNull(),
  party: text("party").notNull(),
  reviewCategory: text("review_category", { enum: queueCategories }).notNull(),
  requestedAction: text("requested_action"),
}, (table) => [
  primaryKey({ columns: [...lineKey(table)] }),
  foreignKey({ columns: [...lineKey(table)], foreignColumns: [...lineKey(reviewBankLines)] }),
  foreignKey({
    columns: [...scopeOf(table), table.generation],
    foreignColumns: [...scopeOf(reviewDrafts), reviewDrafts.generation],
  }),
  uniqueIndex("review_draft_items_order").on(...scopeOf(table), table.generation, table.ordinal),
  check("review_draft_items_valid_ordinal", integerAtLeast(table.ordinal, 0)),
  check("review_draft_items_valid_amount", sql`typeof(${table.amountSen}) = 'integer'`),
  check("review_draft_items_valid_category", oneOf(table.reviewCategory, queueCategories)),
  check("review_draft_items_valid_question", sql`length(trim(${table.question})) > 0`),
]);

export const reviewClientResponses = sqliteTable("review_client_responses", {
  ...reviewLineColumns(),
  responseId: text("response_id").notNull(),
  response: text("response").notNull(),
  recordedAt: text("recorded_at").notNull().default(timestamp),
}, (table) => [
  primaryKey({ columns: [...lineKey(table), table.responseId] }),
  foreignKey({ columns: [...lineKey(table)], foreignColumns: [...lineKey(reviewBankLines)] }),
]);

export const reviewSignOffs = sqliteTable("review_sign_offs", {
  ...reviewScopeColumns(),
  generation: text("generation").notNull(),
  checkedRevision: integer("checked_revision").notNull(),
  signedAt: text("signed_at").notNull(),
  signedBy: text("signed_by").notNull(),
}, (table) => [
  primaryKey({ columns: [...scopeOf(table)] }),
  foreignKey({
    columns: [...scopeOf(table), table.generation],
    foreignColumns: [...scopeOf(reviewStatementGenerations), reviewStatementGenerations.generation],
  }),
  check("review_sign_offs_valid_revision", integerAtLeast(table.checkedRevision, 0)),
]);

export const reviewAssistantRuns = sqliteTable("review_assistant_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...reviewScopeColumns(),
  evidenceKey: text("evidence_key").notNull(),
  requestId: text("request_id").notNull(),
  mode: text("mode", { enum: ["chat", "review"] }).notNull(),
  fingerprint: text("fingerprint").notNull(),
  revision: integer("revision").notNull(),
  lease: text("lease").notNull(),
  expiresAt: integer("expires_at").notNull(),
  status: text("status", { enum: ["pending", "completed"] }).notNull(),
}, (table) => [
  foreignKey({
    columns: [table.ownerId, table.companyId],
    foreignColumns: [companies.ownerId, companies.companyId],
  }),
  uniqueIndex("review_assistant_request").on(...scopeOf(table), table.evidenceKey, table.requestId),
  uniqueIndex("review_assistant_pending").on(...scopeOf(table), table.evidenceKey).where(sql`${table.status} = 'pending'`),
  index("review_assistant_transcript").on(...scopeOf(table), table.id).where(sql`${table.status} = 'completed'`),
  check("review_assistant_valid_mode", oneOf(table.mode, ["chat", "review"])),
  check("review_assistant_valid_status", oneOf(table.status, ["pending", "completed"])),
]);

export const reviewAssistantChunks = sqliteTable("review_assistant_chunks", {
  runId: integer("run_id").notNull().references(() => reviewAssistantRuns.id, { onDelete: "cascade" }),
  ordinal: integer("ordinal").notNull(),
  content: text("content").notNull(),
}, (table) => [
  primaryKey({ columns: [table.runId, table.ordinal] }),
]);

export const reviewCleanups = sqliteTable("review_cleanups", {
  ...reviewScopeColumns(),
  requestKey: text("request_key").notNull(),
  revision: integer("revision").notNull(),
  // An empty object key is the receipt. Other keys remain until R2 confirms their deletion.
  objectKey: text("object_key").notNull(),
}, (table) => [
  primaryKey({ columns: [...scopeOf(table), table.requestKey, table.objectKey] }),
  foreignKey({ columns: [...scopeOf(table)], foreignColumns: [...scopeOf(reviewMonths)] }),
]);
