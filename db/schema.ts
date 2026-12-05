import { sql } from "drizzle-orm";
import { foreignKey, index, integer, primaryKey, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";

export const companies = sqliteTable("companies", {
  userId: text("user_id").notNull(),
  id: text("id").notNull(),
  name: text("name").notNull(),
  contact: text("contact").notNull(),
  email: text("email").notNull().default(""),
  phone: text("phone").notNull().default(""),
}, table => [
  primaryKey({ columns: [table.userId, table.id] }),
]);

export const selections = sqliteTable("selections", {
  userId: text("user_id").primaryKey().notNull(),
  companyId: text("company_id").notNull(),
  period: text("period").notNull(),
  token: text("token").notNull(),
}, table => [
  foreignKey({ columns: [table.userId, table.companyId], foreignColumns: [companies.userId, companies.id] }),
]);

export const workspaces = sqliteTable("workspaces", {
  userId: text("user_id").notNull(),
  companyId: text("company_id").notNull(),
  period: text("period").notNull(),
  revision: text("revision").notNull(),
  version: integer("version").notNull().default(0),
  state: text("state", { mode: "json" }).notNull(),
  stateGeneration: text("state_generation"),
}, table => [
  primaryKey({ columns: [table.userId, table.companyId, table.period] }),
  foreignKey({ columns: [table.userId, table.companyId], foreignColumns: [companies.userId, companies.id] }),
]);

export const workspaceStateChunks = sqliteTable("workspace_state_chunks", {
  userId: text("user_id").notNull(),
  companyId: text("company_id").notNull(),
  period: text("period").notNull(),
  generation: text("generation").notNull(),
  ordinal: integer("ordinal").notNull(),
  content: text("content").notNull(),
}, table => [
  primaryKey({ columns: [table.userId, table.companyId, table.period, table.generation, table.ordinal] }),
  foreignKey({
    columns: [table.userId, table.companyId, table.period],
    foreignColumns: [workspaces.userId, workspaces.companyId, workspaces.period],
  }),
]);

export const files = sqliteTable("files", {
  userId: text("user_id").notNull(),
  companyId: text("company_id").notNull(),
  period: text("period").notNull(),
  id: text("id").notNull(),
  requestId: text("request_id").notNull(),
  fingerprint: text("fingerprint").notNull(),
  objectKey: text("object_key").notNull(),
  name: text("name").notNull(),
  contentType: text("content_type").notNull(),
}, table => [
  primaryKey({ columns: [table.userId, table.companyId, table.period, table.id] }),
  unique().on(table.userId, table.companyId, table.period, table.requestId),
  foreignKey({
    columns: [table.userId, table.companyId, table.period],
    foreignColumns: [workspaces.userId, workspaces.companyId, workspaces.period],
  }),
]);

export const runs = sqliteTable("runs", {
  userId: text("user_id").notNull(),
  companyId: text("company_id").notNull(),
  period: text("period").notNull(),
  revision: text("revision").notNull(),
  requestId: text("request_id").notNull(),
  fingerprint: text("fingerprint").notNull(),
  selection: text("selection").notNull(),
  lease: text("lease").notNull(),
  expiresAt: integer("expires_at").notNull(),
  status: text("status", { enum: ["pending", "completed"] }).notNull(),
}, table => [
  primaryKey({ columns: [table.userId, table.companyId, table.period, table.revision, table.requestId] }),
  index("active_run").on(table.userId, table.companyId, table.period, table.revision, table.selection, table.expiresAt)
    .where(sql`status = 'pending'`),
  foreignKey({
    columns: [table.userId, table.companyId, table.period],
    foreignColumns: [workspaces.userId, workspaces.companyId, workspaces.period],
  }),
]);
