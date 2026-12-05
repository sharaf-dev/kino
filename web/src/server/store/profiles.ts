import { getD1Binding } from "../../../db";
import type { ProfileInput, WorkspaceStore } from "../../workspace/contract";
import { profileInputSchema } from "../../workspace/profile-validation";
import { decodeWorkspaceSnapshot, prepareWorkspaceBootstrap, prepareWorkspaceSnapshot } from "./read";

export async function createCompany(
  ownerId: string,
  id: string,
  profile: ProfileInput,
  db: D1Database = getD1Binding(),
): ReturnType<WorkspaceStore["create"]> {
  const { name, contactName, email, phone } = profileInputSchema.parse(profile);
  const bootstrap = prepareWorkspaceBootstrap(db, ownerId);
  const results = await db.batch([
    ...bootstrap,
    db.prepare(`
      INSERT INTO companies (owner_id, company_id, name, contact_name, email, phone)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (owner_id, company_id) DO NOTHING
      RETURNING company_id
    `).bind(ownerId, id, name, contactName, email, phone),
    // changes() refers to the immediately preceding insert in this batch.
    db.prepare(`
      UPDATE workspace_selections SET company_id = ?
      WHERE owner_id = ? AND changes() = 1
    `).bind(id, ownerId),
    prepareWorkspaceSnapshot(db, ownerId),
  ]);
  return {
    created: results[bootstrap.length].results.length === 1,
    snapshot: decodeWorkspaceSnapshot(results[results.length - 1]),
  };
}

export async function editCompany(
  ownerId: string,
  id: string,
  version: number,
  profile: ProfileInput,
  db: D1Database = getD1Binding(),
): ReturnType<WorkspaceStore["edit"]> {
  const { name, contactName, email, phone } = profileInputSchema.parse(profile);
  const bootstrap = prepareWorkspaceBootstrap(db, ownerId);
  const results = await db.batch([
    ...bootstrap,
    db.prepare(`
      UPDATE companies
      SET name = ?, contact_name = ?, email = ?, phone = ?, version = version + 1
      WHERE owner_id = ? AND company_id = ? AND version = ?
      RETURNING company_id
    `).bind(name, contactName, email, phone, ownerId, id, version),
    prepareWorkspaceSnapshot(db, ownerId),
  ]);

  const snapshot = decodeWorkspaceSnapshot(results[results.length - 1]);
  if (results[bootstrap.length].results.length === 1) return { ok: true, snapshot };
  return snapshot.companies.some((company) => company.id === id)
    ? { ok: false, error: { code: "STALE_PROFILE" } }
    : { ok: false, error: { code: "COMPANY_NOT_FOUND" } };
}
