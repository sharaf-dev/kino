/// <reference types="vite/client" />
/// <reference types="@cloudflare/vitest-pool-workers/types" />
import { applyD1Migrations } from "cloudflare:test";
import { inArray } from "drizzle-orm";
import { beforeAll, expect, test } from "vitest";
import { getDb, getD1Binding } from "./index";
import { companies, companyMonthSummaries, workspaceSelections } from "./schema";
import migration from "../drizzle/0000_workspace.sql?raw";

const ownerId = "accountant-a";
const companyId = "primary";
const period = "2026-11";
const profile = { ownerId, companyId, name: "Sample Company", contactName: "Jo Lee" };
const summary = { ownerId, companyId, period, transactionCount: 0, supportingDocumentCount: 2 };

function insertSelection(owner: string, company: string, month: string) {
  return getD1Binding().prepare(
    "INSERT INTO workspace_selections (owner_id, company_id, period) VALUES (?, ?, ?)",
  ).bind(owner, company, month).run();
}

function insertSummary(owner: string, company: string, month: string, transactions: number, documents: number) {
  return getD1Binding().prepare(
    "INSERT INTO company_month_summaries (owner_id, company_id, period, transaction_count, supporting_document_count) VALUES (?, ?, ?, ?, ?)",
  ).bind(owner, company, month, transactions, documents).run();
}

beforeAll(async () => {
  await applyD1Migrations(getD1Binding(), [{
    name: "0000_workspace.sql",
    queries: migration.split("--> statement-breakpoint").map((statement) => statement.trim()),
  }]);
  await getDb().insert(companies).values([
    profile,
    { ...profile, ownerId: "accountant-b" },
    { ...profile, ownerId: "accountant-b", companyId: "meranti" },
  ]);
});

test("stores profiles, selections and summaries scoped by owner and calendar period", async () => {
  const db = getDb();
  const owners = [ownerId, "accountant-b"];
  const defaults = {
    email: null,
    phone: null,
    version: 1,
    createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
  };
  expect(await db.select().from(companies)
    .where(inArray(companies.ownerId, owners))
    .orderBy(companies.ownerId, companies.companyId)).toEqual([
    { ...profile, ...defaults },
    { ...profile, ...defaults, ownerId: "accountant-b", companyId: "meranti" },
    { ...profile, ...defaults, ownerId: "accountant-b" },
  ]);

  const selection = { ownerId, companyId, period };
  const secondOwnerSelection = { ...selection, ownerId: "accountant-b" };
  await db.insert(workspaceSelections).values([selection, secondOwnerSelection]);
  expect(await db.select().from(workspaceSelections)
    .where(inArray(workspaceSelections.ownerId, owners))
    .orderBy(workspaceSelections.ownerId)).toEqual([selection, secondOwnerSelection]);

  const secondOwnerSummary = { ...summary, ownerId: "accountant-b" };
  const secondPeriodSummary = { ...summary, period: "2026-12" };
  await db.insert(companyMonthSummaries).values([summary, secondOwnerSummary, secondPeriodSummary]);
  expect(await db.select().from(companyMonthSummaries)
    .where(inArray(companyMonthSummaries.ownerId, owners))
    .orderBy(companyMonthSummaries.ownerId, companyMonthSummaries.period)).toEqual([
    summary, secondPeriodSummary, secondOwnerSummary,
  ]);
});

test("rejects duplicate company, selection and summary keys", async () => {
  const binding = getD1Binding();
  await expect(binding.prepare(
    "INSERT INTO companies (owner_id, company_id, name, contact_name) VALUES (?, ?, ?, ?)",
  ).bind(ownerId, companyId, "Duplicate", profile.contactName).run()).rejects.toThrow(/UNIQUE constraint failed/);

  const owner = "duplicates";
  await getDb().insert(companies).values([{ ...profile, ownerId: owner }, { ...profile, ownerId: owner, companyId: "meranti" }]);
  await insertSelection(owner, companyId, period);
  await expect(insertSelection(owner, "meranti", period)).rejects.toThrow(/UNIQUE constraint failed/);
  await insertSummary(owner, companyId, period, 0, 2);
  await expect(insertSummary(owner, companyId, period, 0, 2)).rejects.toThrow(/UNIQUE constraint failed/);
});

test("rejects relationships to a company held only by another owner", async () => {
  const owner = "cross-owner";
  await getDb().insert(companies).values({ ...profile, ownerId: owner });
  await expect(insertSelection(owner, "meranti", period)).rejects.toThrow(/FOREIGN KEY constraint failed/);
  await expect(insertSummary(owner, "meranti", period, 0, 2)).rejects.toThrow(/FOREIGN KEY constraint failed/);
});

test.each(["2026-00", "2026-13", "2026-1", "26-11", "year-11", "2026-11\0extra"])(
  "rejects invalid calendar period %j in selections and summaries",
  async (invalidPeriod) => {
    const owner = "invalid-period";
    await getDb().insert(companies).values({ ...profile, ownerId: owner }).onConflictDoNothing();
    await expect(insertSelection(owner, companyId, invalidPeriod)).rejects.toThrow(/workspace_selections_valid_period/);
    await expect(insertSummary(owner, companyId, invalidPeriod, 0, 2)).rejects.toThrow(/company_month_summaries_valid_period/);
  },
);

test.each([-1, 1.5])("rejects invalid count %s in either summary field", async (invalidCount) => {
  await expect(insertSummary(ownerId, companyId, "2027-01", invalidCount, 0)).rejects.toThrow(
    /company_month_summaries_valid_transaction_count/,
  );
  await expect(insertSummary(ownerId, companyId, "2027-01", 0, invalidCount)).rejects.toThrow(
    /company_month_summaries_valid_supporting_document_count/,
  );
});

test.each([0, -1, 1.5])("rejects invalid profile version %s", async (version) => {
  await expect(getD1Binding().prepare(
    "INSERT INTO companies (owner_id, company_id, name, contact_name, version) VALUES (?, ?, ?, ?, ?)",
  ).bind(ownerId, "invalid-version", profile.name, profile.contactName, version).run()).rejects.toThrow(
    /companies_positive_version/,
  );
});
