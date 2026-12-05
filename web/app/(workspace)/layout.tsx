import { headers } from "next/headers";
import type { ReactNode } from "react";
import { loadWorkspace } from "../../src/server/load-workspace";
import { WorkspaceProvider } from "../../src/ui/workspace/WorkspaceProvider";
import { WorkspaceShell } from "../../src/ui/workspace/WorkspaceShell";
import styles from "../../src/ui/workspace/WorkspaceShell.module.css";

export const dynamic = "force-dynamic";

export default async function ProtectedWorkspaceLayout({ children }: { children: ReactNode }) {
  const requestHeaders = await headers();
  const returnTo = requestHeaders.get("x-kino-workspace-path") ?? "/month-end-review";
  const snapshot = await loadWorkspace(returnTo);

  if (!snapshot) {
    return (
      <main className={styles.denied}>
        <h1>Access denied</h1>
        <p>This workspace is restricted to the designated accountant.</p>
      </main>
    );
  }

  return (
    <WorkspaceProvider initialSnapshot={snapshot}>
      <WorkspaceShell>{children}</WorkspaceShell>
    </WorkspaceProvider>
  );
}
