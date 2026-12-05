import { unstable_noStore as noStore } from "next/cache";
import type { Snapshot, WorkspaceStore } from "../workspace/contract";
import { requireAccountantPage } from "./access/accountant";
import { readWorkspace } from "./store/read";

type WorkspacePage =
  | { status: "authorized"; snapshot: Snapshot }
  | { status: "setup-required"; userId: string }
  | { status: "access-denied" };

export async function loadWorkspace(
  returnTo: string,
  read: WorkspaceStore["read"] = readWorkspace,
): Promise<WorkspacePage> {
  noStore();
  const access = await requireAccountantPage(returnTo);
  if (access.status !== "authorized") return access;
  const { accountant } = access;

  const {
    companies,
    selection: { companyId, period },
    summary: { transactionCount, supportingDocumentCount },
  } = await read(accountant.userId);

  return {
    status: "authorized",
    snapshot: {
      accountant: { displayName: accountant.displayName },
      companies: companies.map(({ id, name, contactName, email, phone, version }) => ({
        id, name, contactName, email, phone, version,
      })),
      selection: { companyId, period },
      summary: { transactionCount, supportingDocumentCount },
    },
  };
}
