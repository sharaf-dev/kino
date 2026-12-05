/// <reference types="vite/client" />
/// <reference types="@cloudflare/vitest-pool-workers/types" />
import { applyD1Migrations } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeAll, expect, test } from "vitest";
import { getDb, getD1Binding } from "../../../db";
import { companies, companyMonthSummaries, workspaceSelections } from "../../../db/schema";
import migration from "../../../drizzle/0000_workspace.sql?raw";
import { decodeWorkspaceSnapshot, prepareWorkspaceSnapshot, readWorkspace } from "./read";

beforeAll(async () => {
  await applyD1Migrations(getD1Binding(), [{
    name: "0000_workspace.sql",
    queries: migration.split("--> statement-breakpoint").map((statement) => statement.trim()),
  }]);
});

const seedDetails = [
  { id: "primary", name: "Seng Hin Trading Sdn Bhd", contactName: "Mr Tan" },
  { id: "meranti", name: "Meranti Services Sdn Bhd", contactName: "Ms Lim" },
  { id: "bayu", name: "Bayu Retail Sdn Bhd", contactName: "Ms Lee" },
];

test("concurrent first access creates one ordered directory and one default selection", async () => {
  const ownerId = "first-access";
  const snapshots = await Promise.all(Array.from({ length: 3 }, () => readWorkspace(ownerId)));
  const expected = {
    companies: seedDetails.map((seed) => ({ ...seed, email: null, phone: null, version: 1 })),
    selection: { companyId: "primary", period: "2026-11" },
    summary: { transactionCount: 0, supportingDocumentCount: 0 },
  };
  expect(snapshots).toEqual([expected, expected, expected]);
  const db = getDb();
  expect(await db.select().from(companies).where(eq(companies.ownerId, ownerId))).toHaveLength(3);
  expect(await db.select().from(workspaceSelections).where(eq(workspaceSelections.ownerId, ownerId))).toHaveLength(1);
  expect(await db.select().from(companyMonthSummaries).where(eq(companyMonthSummaries.ownerId, ownerId))).toEqual([]);
});

test("repeated reads preserve edited seeds, added companies and the selected company and period", async () => {
  const ownerId = "repeat-read";
  const otherOwner = "other-owner";
  await Promise.all([readWorkspace(ownerId), readWorkspace(otherOwner)]);

  const db = getDb();
  const binding = getD1Binding();
  const update = binding.prepare(`
    UPDATE companies
    SET name = ?, contact_name = ?, email = ?, phone = ?, version = ?
    WHERE owner_id = ? AND company_id = ?
  `).bind("Updated", "Jo Lee", "jo@example.com", "555-0100", 2, ownerId, "meranti");
  const active = binding.prepare(`
    UPDATE workspace_selections SET company_id = ?, period = ? WHERE owner_id = ?
  `).bind("meranti", "2026-12", ownerId);
  const inserted = { ownerId, name: "Demo Studio", contactName: "Jo Lee" };
  await db.insert(companies).values([
    { ...inserted, companyId: "z", createdAt: "2026-11-01T00:00:00.000Z" },
    { ...inserted, companyId: "y", createdAt: "2026-11-01T00:00:00.000Z" },
    { ...inserted, companyId: "a", createdAt: "2026-11-02T00:00:00.000Z" },
    { ...inserted, ownerId: otherOwner, companyId: "private-other" },
  ]);
  await db.insert(companyMonthSummaries).values([
    { ownerId, companyId: "meranti", period: "2026-12", transactionCount: 7, supportingDocumentCount: 8 },
    { ownerId, companyId: "meranti", period: "2026-11", transactionCount: 5, supportingDocumentCount: 6 },
    { ownerId, companyId: "primary", period: "2026-12", transactionCount: 3, supportingDocumentCount: 4 },
    { ownerId: otherOwner, companyId: "meranti", period: "2026-12", transactionCount: 90, supportingDocumentCount: 91 },
  ]);

  const [, , selected] = await binding.batch([update, active, prepareWorkspaceSnapshot(binding, ownerId)]);
  const snapshot = decodeWorkspaceSnapshot(selected);
  expect(snapshot.companies.map((company) => company.id)).toEqual(["primary", "meranti", "bayu", "y", "z", "a"]);
  expect(snapshot.companies[1]).toEqual({
    id: "meranti", name: "Updated", contactName: "Jo Lee", email: "jo@example.com", phone: "555-0100", version: 2,
  });
  expect(snapshot.selection).toEqual({ companyId: "meranti", period: "2026-12" });
  expect(snapshot.summary).toEqual({ transactionCount: 7, supportingDocumentCount: 8 });
  expect(await readWorkspace(ownerId)).toEqual(snapshot);
});

test("repair handles legacy selections and recomputes counts using the repaired keys", async () => {
  const binding = getD1Binding();
  const db = getDb();
  const missing = "legacy-missing";
  const invalid = "legacy-period";
  const both = "legacy-both";

  // Temporarily model the older selection table without today's constraints.
  await binding.batch([
    binding.prepare("ALTER TABLE workspace_selections RENAME TO current_workspace_selections"),
    binding.prepare(`
      CREATE TABLE workspace_selections (
        owner_id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        period TEXT NOT NULL
      )
    `),
  ]);
  try {
    await readWorkspace(missing);
    await readWorkspace(invalid);
    await db.delete(companies).where(eq(companies.ownerId, missing));
    await binding.batch([
      binding.prepare("UPDATE workspace_selections SET company_id = ?, period = ? WHERE owner_id = ?")
        .bind("bayu", "2026-12", missing),
      binding.prepare("UPDATE workspace_selections SET company_id = ?, period = ? WHERE owner_id = ?")
        .bind("meranti", "2026-13", invalid),
      binding.prepare("INSERT INTO workspace_selections VALUES (?, ?, ?)")
        .bind(both, "unknown", "2026-11\0suffix"),
    ]);
    await db.insert(companies).values({
      ownerId: missing, companyId: "primary", name: "Retained Primary", contactName: "Jo Lee",
    });
    await db.insert(companyMonthSummaries).values([
      { ownerId: missing, companyId: "primary", period: "2026-12", transactionCount: 3, supportingDocumentCount: 4 },
      { ownerId: invalid, companyId: "meranti", period: "2026-11", transactionCount: 5, supportingDocumentCount: 6 },
    ]);

    const repairedMissing = await readWorkspace(missing);
    expect(repairedMissing.companies.map((company) => company.id)).toEqual(["primary", "meranti", "bayu"]);
    expect(repairedMissing.companies[0].name).toBe("Retained Primary");
    expect(repairedMissing.selection).toEqual({ companyId: "primary", period: "2026-12" });
    expect(repairedMissing.summary).toEqual({ transactionCount: 3, supportingDocumentCount: 4 });

    const repairedPeriod = await readWorkspace(invalid);
    expect(repairedPeriod.selection).toEqual({ companyId: "meranti", period: "2026-11" });
    expect(repairedPeriod.summary).toEqual({ transactionCount: 5, supportingDocumentCount: 6 });

    const repairedBoth = await readWorkspace(both);
    expect(repairedBoth.selection).toEqual({ companyId: "primary", period: "2026-11" });
    expect(repairedBoth.summary).toEqual({ transactionCount: 0, supportingDocumentCount: 0 });
    expect(await readWorkspace(missing)).toEqual(repairedMissing);
  } finally {
    await binding.batch([
      binding.prepare("DROP TABLE workspace_selections"),
      binding.prepare("ALTER TABLE current_workspace_selections RENAME TO workspace_selections"),
    ]);
  }
});

test("rolls back the default selection and seeds if bootstrap fails", async () => {
  const ownerId = "bootstrap-failure";
  const binding = getD1Binding();
  await binding.prepare(`
    CREATE TRIGGER reject_last_seed
    BEFORE INSERT ON companies
    WHEN NEW.owner_id = 'bootstrap-failure' AND NEW.company_id = 'bayu'
    BEGIN
      SELECT RAISE(ABORT, 'bootstrap test failure');
    END
  `).run();

  try {
    await expect(readWorkspace(ownerId)).rejects.toThrow(/bootstrap test failure/);
    const db = getDb();
    expect(await db.select().from(companies).where(eq(companies.ownerId, ownerId))).toEqual([]);
    expect(await db.select().from(workspaceSelections).where(eq(workspaceSelections.ownerId, ownerId))).toEqual([]);
  } finally {
    await binding.prepare("DROP TRIGGER reject_last_seed").run();
  }
});
