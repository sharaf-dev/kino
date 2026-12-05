/// <reference types="vite/client" />
/// <reference types="@cloudflare/vitest-pool-workers/types" />
import { applyD1Migrations } from "cloudflare:test";
import { and, eq } from "drizzle-orm";
import { beforeAll, expect, test } from "vitest";
import { getDb, getD1Binding } from "../../../db";
import { companies, companyMonthSummaries, workspaceSelections } from "../../../db/schema";
import migration from "../../../drizzle/0000_workspace.sql?raw";
import { readWorkspace } from "./read";
import { selectCompany } from "./select";

beforeAll(async () => {
  await applyD1Migrations(getD1Binding(), [{
    name: "0000_workspace.sql",
    queries: migration.split("--> statement-breakpoint").map((statement) => statement.trim()),
  }]);
});

test("switching preserves the period, and renamed profiles and all four scoped counts survive a fresh read", async () => {
  const ownerId = "switch-matrix";
  await readWorkspace(ownerId);
  const db = getDb();
  await db.insert(companyMonthSummaries).values([
    { ownerId, companyId: "primary", period: "2026-11", transactionCount: 1, supportingDocumentCount: 2 },
    { ownerId, companyId: "primary", period: "2026-12", transactionCount: 3, supportingDocumentCount: 4 },
    { ownerId, companyId: "meranti", period: "2026-11", transactionCount: 5, supportingDocumentCount: 6 },
    { ownerId, companyId: "meranti", period: "2026-12", transactionCount: 7, supportingDocumentCount: 8 },
  ]);
  await db.update(companies).set({
    name: "Renamed Meranti Services",
    email: "meranti@example.test",
    version: 2,
  }).where(and(eq(companies.ownerId, ownerId), eq(companies.companyId, "meranti")));
  const original = await readWorkspace(ownerId);
  const originalSummaries = await db.select().from(companyMonthSummaries)
    .where(eq(companyMonthSummaries.ownerId, ownerId));

  const cases = [
    { period: "2026-11", companyId: "meranti", transactionCount: 5, supportingDocumentCount: 6 },
    { period: "2026-11", companyId: "primary", transactionCount: 1, supportingDocumentCount: 2 },
    { period: "2026-12", companyId: "meranti", transactionCount: 7, supportingDocumentCount: 8 },
    { period: "2026-12", companyId: "primary", transactionCount: 3, supportingDocumentCount: 4 },
  ];

  for (const { period, companyId, transactionCount, supportingDocumentCount } of cases) {
    await db.update(workspaceSelections).set({ period }).where(eq(workspaceSelections.ownerId, ownerId));
    const expected = {
      companies: original.companies,
      selection: { companyId, period },
      summary: { transactionCount, supportingDocumentCount },
    };
    expect(await selectCompany(ownerId, companyId)).toEqual({ ok: true, snapshot: expected });
    const reopened = await readWorkspace(ownerId);
    expect(reopened).toEqual(expected);
    const active = reopened.companies.find(({ id }) => id === reopened.selection.companyId);
    if (companyId === "meranti") {
      expect(active).toMatchObject({ name: "Renamed Meranti Services", contactName: "Ms Lim", email: "meranti@example.test" });
    } else {
      expect(active).toMatchObject({ contactName: "Mr Tan", email: null });
    }
  }

  expect(await db.select().from(companyMonthSummaries).where(eq(companyMonthSummaries.ownerId, ownerId)))
    .toEqual(originalSummaries);
  expect(await selectCompany(ownerId, "bayu")).toEqual({
    ok: true,
    snapshot: {
      companies: original.companies,
      selection: { companyId: "bayu", period: "2026-12" },
      summary: { transactionCount: 0, supportingDocumentCount: 0 },
    },
  });
});

test("unknown and other-owner IDs leave both workspaces intact", async () => {
  const ownerId = "switch-current-owner";
  const otherOwner = "switch-other-owner";
  const before = await readWorkspace(ownerId);
  await readWorkspace(otherOwner);
  await getDb().insert(companies).values({
    ownerId: otherOwner, companyId: "other-company", name: "Other Demo Company", contactName: "Demo Contact",
  });
  const otherBefore = await readWorkspace(otherOwner);

  for (const companyId of ["unknown", "other-company"]) {
    expect(await selectCompany(ownerId, companyId)).toEqual({ ok: false, error: { code: "COMPANY_NOT_FOUND" } });
  }
  expect(await readWorkspace(ownerId)).toEqual(before);
  expect(await readWorkspace(otherOwner)).toEqual(otherBefore);
});

test("concurrent switches each return the selection and counts from their own atomic batch", async () => {
  const ownerId = "switch-concurrency";
  const before = await readWorkspace(ownerId);
  const period = before.selection.period;
  await getDb().insert(companyMonthSummaries).values([
    { ownerId, companyId: "meranti", period, transactionCount: 5, supportingDocumentCount: 6 },
    { ownerId, companyId: "bayu", period, transactionCount: 7, supportingDocumentCount: 8 },
  ]);

  const [meranti, bayu] = await Promise.all([
    selectCompany(ownerId, "meranti"),
    selectCompany(ownerId, "bayu"),
  ]);
  expect(meranti).toEqual({ ok: true, snapshot: {
    companies: before.companies,
    selection: { companyId: "meranti", period },
    summary: { transactionCount: 5, supportingDocumentCount: 6 },
  } });
  expect(bayu).toEqual({ ok: true, snapshot: {
    companies: before.companies,
    selection: { companyId: "bayu", period },
    summary: { transactionCount: 7, supportingDocumentCount: 8 },
  } });
  const reopened = await readWorkspace(ownerId);
  expect([meranti, bayu]).toContainEqual({ ok: true, snapshot: reopened });
});
