import { headers } from "next/headers";
import type { ReactNode } from "react";
import { loadWorkspace } from "../../src/server/load-workspace";
import { WorkspaceProvider } from "../../src/ui/workspace/WorkspaceProvider";
import { WorkspaceShell } from "../../src/ui/workspace/WorkspaceShell";

export const dynamic = "force-dynamic";

export default async function ProtectedWorkspaceLayout({ children }: { children: ReactNode }) {
  const requestHeaders = await headers();
  const returnTo = requestHeaders.get("x-kino-workspace-path") ?? "/month-end-review";
  const snapshot = await loadWorkspace(returnTo);

  return (
    <WorkspaceProvider initialSnapshot={snapshot}>
      <WorkspaceShell>{children}</WorkspaceShell>
    </WorkspaceProvider>
  );
}
