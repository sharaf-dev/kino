import { getD1Binding } from "../../../db";
import type { StoreMutationResult } from "../../workspace/contract";
import { decodeWorkspaceSnapshot, prepareWorkspaceSnapshot } from "./read";

export async function selectCompany(
  ownerId: string,
  companyId: string,
  db: D1Database = getD1Binding(),
): Promise<StoreMutationResult<"COMPANY_NOT_FOUND">> {
  const update = db.prepare(`
    UPDATE workspace_selections
    SET company_id = ?2
    WHERE owner_id = ?1 AND EXISTS (
      SELECT 1 FROM companies WHERE owner_id = ?1 AND company_id = ?2
    )
    RETURNING company_id
  `).bind(ownerId, companyId);

  const [changed, snapshot] = await db.batch([
    update,
    prepareWorkspaceSnapshot(db, ownerId),
  ]);

  if (!changed.results.length) return { ok: false, error: { code: "COMPANY_NOT_FOUND" } };
  return { ok: true, snapshot: decodeWorkspaceSnapshot(snapshot) };
}
