import { expect, test } from "vitest";
import type { WorkspaceClient, WorkspaceStore } from "../contract";
import { makeSnapshot } from "./snapshot";

const snapshot = makeSnapshot();
const { companies, selection, summary } = snapshot;
const data = { companies, selection, summary };

const store: WorkspaceStore = {
  read: async () => data,
  create: async () => ({ snapshot: data, created: true }),
  edit: async () => ({ ok: false, error: { code: "STALE_PROFILE" } }),
  select: async () => ({ ok: true, snapshot: data }),
};

const client: WorkspaceClient = {
  read: async () => ({ ok: true, snapshot }),
  create: async () => ({ ok: true, snapshot }),
  edit: async () => ({ ok: false, error: { code: "STALE_PROFILE" } }),
  select: async () => ({ ok: true, snapshot }),
};

test("synthetic store and browser responses have exactly the workspace fields", async () => {
  expect(await store.read("synthetic-owner")).toEqual(data);
  const response = await client.read();

  expect(response.ok).toBe(true);
  if (!response.ok) throw new Error(response.error.code);
  expect(JSON.parse(JSON.stringify(response.snapshot))).toEqual({
    accountant: { displayName: "Demo Accountant" },
    companies: [
      {
        id: "primary", name: "Seng Hin Trading Sdn Bhd", contactName: "Mr Tan",
        email: null, phone: null, version: 1,
      },
      {
        id: "meranti", name: "Meranti Services Sdn Bhd", contactName: "Ms Lim",
        email: null, phone: null, version: 1,
      },
      {
        id: "bayu", name: "Bayu Retail Sdn Bhd", contactName: "Ms Lee",
        email: null, phone: null, version: 1,
      },
    ],
    selection: { companyId: "primary", period: "2026-11" },
    summary: { transactionCount: 0, supportingDocumentCount: 0 },
  });
});

test("overrides can model same-name profiles and populated periods without carrying owner IDs", () => {
  const duplicate = { ...companies[0], id: "duplicate", contactName: "Demo Contact", ownerId: "synthetic-owner" };
  const changed = makeSnapshot({
    companies: [...companies, duplicate],
    selection: { companyId: duplicate.id, period: "2026-12" },
    summary: { transactionCount: 5, supportingDocumentCount: 6 },
  });

  expect(changed.companies.at(-1)).toEqual({
    ...companies[0],
    id: "duplicate",
    contactName: "Demo Contact",
  });
  expect(changed.selection).toEqual({ companyId: "duplicate", period: "2026-12" });
  expect(changed.summary).toEqual({ transactionCount: 5, supportingDocumentCount: 6 });
  expect(JSON.stringify(changed)).not.toContain("synthetic-owner");
  expect(makeSnapshot()).toEqual(snapshot);
});
