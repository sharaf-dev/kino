import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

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
