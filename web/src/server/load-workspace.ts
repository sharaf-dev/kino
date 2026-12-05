import { unstable_noStore as noStore } from "next/cache";
import type { Snapshot, WorkspaceStore } from "../workspace/contract";
import { requireAccountantPage } from "./access/accountant";
import { readWorkspace } from "./store/read";

export async function loadWorkspace(
  returnTo: string,
  read: WorkspaceStore["read"] = readWorkspace,
): Promise<Snapshot | null> {
  noStore();
  const accountant = await requireAccountantPage(returnTo);
  if (!accountant) return null;

  const {
    companies,
    selection: { companyId, period },
    summary: { transactionCount, supportingDocumentCount },
  } = await read(accountant.userId);

  return {
    accountant: { displayName: accountant.displayName },
    companies: companies.map(({ id, name, contactName, email, phone, version }) => ({
      id, name, contactName, email, phone, version,
    })),
    selection: { companyId, period },
    summary: { transactionCount, supportingDocumentCount },
  };
}
