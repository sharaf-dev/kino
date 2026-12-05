import { getD1Binding } from "../../../db";
import type { Company, WorkspaceData } from "../../workspace/contract";

const primary = ["primary", "Seng Hin Trading Sdn Bhd", "Mr Tan"] as const;
const meranti = ["meranti", "Meranti Services Sdn Bhd", "Ms Lim"] as const;
const bayu = ["bayu", "Bayu Retail Sdn Bhd", "Ms Lee"] as const;
const defaultPeriod = "2026-11";

type SnapshotRow = Company & {
  selectedCompanyId: string;
  period: string;
  transactionCount: number;
  supportingDocumentCount: number;
};

/** Include all these statements in the same D1 batch. */
export function prepareWorkspaceBootstrap(db: D1Database, ownerId: string): D1PreparedStatement[] {
  return [
    db.prepare(`
      INSERT INTO companies (owner_id, company_id, name, contact_name)
      VALUES (?, ?, ?, ?)
      ON CONFLICT (owner_id, company_id) DO NOTHING
    `).bind(ownerId, ...primary),
    db.prepare(`
      WITH current_selection AS (
        SELECT
          active.company_id,
          selection.period,
          selection.period GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'
            AND length(CAST(selection.period AS BLOB)) = 7
            AND substr(selection.period, 6, 2) BETWEEN '01' AND '12' AS valid_period
        FROM (SELECT ?1 AS owner_id) AS owner
        LEFT JOIN workspace_selections AS selection ON selection.owner_id = owner.owner_id
        LEFT JOIN companies AS active
          ON active.owner_id = selection.owner_id AND active.company_id = selection.company_id
      )
      INSERT INTO workspace_selections (owner_id, company_id, period)
      SELECT ?1, COALESCE(company_id, ?2), CASE WHEN valid_period THEN period ELSE ?3 END
      FROM current_selection
      WHERE company_id IS NULL OR valid_period IS NOT 1
      ON CONFLICT (owner_id) DO UPDATE
        SET company_id = excluded.company_id, period = excluded.period
    `).bind(ownerId, primary[0], defaultPeriod),
    // Repair a missing selected company before inserting any missing non-primary seeds.
    db.prepare(`
      INSERT INTO companies (owner_id, company_id, name, contact_name)
      VALUES (?1, ?2, ?3, ?4), (?1, ?5, ?6, ?7)
      ON CONFLICT (owner_id, company_id) DO NOTHING
    `).bind(ownerId, ...meranti, ...bayu),
  ];
}

export function prepareWorkspaceSnapshot(db: D1Database, ownerId: string): D1PreparedStatement {
  return db.prepare(`
    SELECT
      directory.company_id AS id,
      directory.name,
      directory.contact_name AS contactName,
      directory.email,
      directory.phone,
      directory.version,
      selection.company_id AS selectedCompanyId,
      selection.period,
      COALESCE(summary.transaction_count, 0) AS transactionCount,
      COALESCE(summary.supporting_document_count, 0) AS supportingDocumentCount
    FROM workspace_selections AS selection
    JOIN companies AS directory ON directory.owner_id = selection.owner_id
    LEFT JOIN company_month_summaries AS summary
      ON summary.owner_id = selection.owner_id
      AND summary.company_id = selection.company_id
      AND summary.period = selection.period
    WHERE selection.owner_id = ?1
    ORDER BY CASE directory.company_id WHEN ?2 THEN 0 WHEN ?3 THEN 1 WHEN ?4 THEN 2 ELSE 3 END,
      directory.created_at, directory.company_id
  `).bind(ownerId, primary[0], meranti[0], bayu[0]);
}

export function decodeWorkspaceSnapshot(result: D1Result<unknown>): WorkspaceData {
  const rows = result.results as SnapshotRow[];
  const selection = rows[0];
  if (!selection || !rows.some((company) => company.id === selection.selectedCompanyId)) {
    throw new Error("The workspace selection is unavailable.");
  }
  return {
    companies: rows.map(({ id, name, contactName, email, phone, version }) => ({
      id, name, contactName, email, phone, version,
    })),
    selection: { companyId: selection.selectedCompanyId, period: selection.period },
    summary: {
      transactionCount: selection.transactionCount,
      supportingDocumentCount: selection.supportingDocumentCount,
    },
  };
}

export async function readWorkspace(
  ownerId: string,
  db: D1Database = getD1Binding(),
): Promise<WorkspaceData> {
  const results = await db.batch([
    ...prepareWorkspaceBootstrap(db, ownerId),
    prepareWorkspaceSnapshot(db, ownerId),
  ]);
  return decodeWorkspaceSnapshot(results[results.length - 1]);
}
