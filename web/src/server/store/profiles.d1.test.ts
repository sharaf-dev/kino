/// <reference types="vite/client" />
/// <reference types="@cloudflare/vitest-pool-workers/types" />
import { applyD1Migrations } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeAll, expect, test } from "vitest";
import { getDb, getD1Binding } from "../../../db";
import { companies, companyMonthSummaries, workspaceSelections } from "../../../db/schema";
import migration from "../../../drizzle/0000_workspace.sql?raw";
import { createCompany, editCompany } from "./profiles";
import { readWorkspace } from "./read";

const createId = "7538b9ca-c33c-4b38-a09e-6c2353df85c9";
const profile = { name: "Demo Studio", contactName: "Jo Lee", email: null, phone: null };

beforeAll(async () => {
  await applyD1Migrations(getD1Binding(), [{
    name: "0000_workspace.sql",
    queries: migration.split("--> statement-breakpoint").map((statement) => statement.trim()),
  }]);
});

test("concurrent submits create once, activate with the current period, and allow duplicate names", async () => {
  const ownerId = "concurrent-create";
  const db = getDb();
  await readWorkspace(ownerId);
  await db.update(workspaceSelections).set({ period: "2026-12" }).where(eq(workspaceSelections.ownerId, ownerId));

  const input = { name: " Seng Hin Trading Sdn Bhd ", contactName: " Jo Lee ", email: " ", phone: " 555-0100 " };
  const responses = await Promise.all([
    createCompany(ownerId, createId, input),
    createCompany(ownerId, createId, input),
    createCompany(ownerId, createId, input),
  ]);
  expect(responses.filter(({ created }) => created)).toHaveLength(1);
  for (const { snapshot } of responses) {
    expect(snapshot.selection).toEqual({ companyId: createId, period: "2026-12" });
    expect(snapshot.summary).toEqual({ transactionCount: 0, supportingDocumentCount: 0 });
    expect(snapshot.companies.filter(({ name }) => name === "Seng Hin Trading Sdn Bhd")).toHaveLength(2);
    expect(snapshot.companies.filter(({ id }) => id === createId)).toEqual([{
      id: createId, name: "Seng Hin Trading Sdn Bhd", contactName: "Jo Lee", email: null, phone: "555-0100", version: 1,
    }]);
  }
});

test("replaying a create ID after a switch or edit preserves the current selection and edited profile", async () => {
  const ownerId = "replay-create";
  const created = await createCompany(ownerId, createId, profile);
  expect(created.created).toBe(true);
  expect(created.snapshot.selection.companyId).toBe(createId);
  const changed = { ...profile, contactName: "Mo Lee" };
  const edited = await editCompany(ownerId, createId, 1, changed);
  expect(edited.ok).toBe(true);

  const db = getDb();
  await db.update(workspaceSelections).set({ companyId: "meranti", period: "2026-12" }).where(eq(workspaceSelections.ownerId, ownerId));
  await db.insert(companyMonthSummaries).values({
    ownerId, companyId: "meranti", period: "2026-12", transactionCount: 3, supportingDocumentCount: 4,
  });
  const replay = await createCompany(ownerId, createId, profile);

  expect(replay.created).toBe(false);
  expect(replay.snapshot.selection).toEqual({ companyId: "meranti", period: "2026-12" });
  expect(replay.snapshot.summary).toEqual({ transactionCount: 3, supportingDocumentCount: 4 });
  expect(replay.snapshot.companies.find(({ id }) => id === createId)).toEqual({ id: createId, ...changed, version: 2 });
});

test("activation failure rolls back the company and the same create ID can retry", async () => {
  const ownerId = "create-rollback";
  const db = getDb();
  const binding = getD1Binding();
  const initial = await readWorkspace(ownerId);
  await binding.prepare(`
    CREATE TRIGGER reject_activation
    BEFORE UPDATE OF company_id ON workspace_selections
    WHEN NEW.owner_id = 'create-rollback'
    BEGIN
      SELECT RAISE(ABORT, 'activation test failure');
    END
  `).run();

  try {
    await expect(createCompany(ownerId, createId, profile)).rejects.toThrow(/activation test failure/);
    expect(await db.select().from(companies).where(eq(companies.ownerId, ownerId))).toHaveLength(3);
    expect(await readWorkspace(ownerId)).toEqual(initial);
  } finally {
    await binding.prepare("DROP TRIGGER reject_activation").run();
  }

  const retry = await createCompany(ownerId, createId, profile);
  expect(retry.created).toBe(true);
  expect(retry.snapshot.selection.companyId).toBe(createId);
});

test("versioned edits retain stable IDs and scoped counts, reject stale versions and hide out-of-scope IDs", async () => {
  const ownerId = "rename";
  const otherOwner = "rename-other-owner";
  const db = getDb();
  await readWorkspace(ownerId);
  await createCompany(otherOwner, createId, profile);
  await db.insert(companyMonthSummaries).values([
    { ownerId, companyId: "primary", period: "2026-11", transactionCount: 1, supportingDocumentCount: 2 },
    { ownerId, companyId: "primary", period: "2026-12", transactionCount: 3, supportingDocumentCount: 4 },
    { ownerId, companyId: "meranti", period: "2026-11", transactionCount: 5, supportingDocumentCount: 6 },
    { ownerId: otherOwner, companyId: "primary", period: "2026-11", transactionCount: 7, supportingDocumentCount: 8 },
  ]);
  const rename = { ...profile, name: "Updated Studio", email: " jo@example.com ", phone: "" };
  const responses = await Promise.all([
    editCompany(ownerId, "primary", 1, rename),
    editCompany(ownerId, "primary", 1, rename),
  ]);
  expect(responses.filter(({ ok }) => ok)).toHaveLength(1);
  expect(responses).toContainEqual({ ok: false, error: { code: "STALE_PROFILE" } });
  const accepted = responses.find((result) => result.ok);
  expect(accepted?.snapshot.companies[0]).toEqual({
    id: "primary", ...rename, email: "jo@example.com", phone: null, version: 2,
  });
  expect(accepted?.snapshot.selection).toEqual({ companyId: "primary", period: "2026-11" });
  expect(accepted?.snapshot.summary).toEqual({ transactionCount: 1, supportingDocumentCount: 2 });
  expect(await readWorkspace(ownerId)).toEqual(accepted?.snapshot);
  expect(await editCompany(ownerId, createId, 1, rename)).toEqual({
    ok: false, error: { code: "COMPANY_NOT_FOUND" },
  });
  expect((await readWorkspace(otherOwner)).companies.find(({ id }) => id === createId)).toEqual({
    id: createId, ...profile, version: 1,
  });
});
