"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Sidebar } from "./Sidebar";
import { useWorkspace } from "./WorkspaceProvider";
import styles from "./WorkspaceShell.module.css";

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const currentPath = pathname === "/company-setup" ? "/company-setup" : "/month-end-review";
  const title = currentPath === "/company-setup" ? "Company setup" : "Month-end review";
  const { snapshot, actions } = useWorkspace();

  return (
    <div className={styles.shell}>
      <Sidebar snapshot={snapshot} currentPath={currentPath} select={actions.select} />
      <div>
        <header className={styles.header}>
          <span>Workspace</span>
          <span className={styles.divider} aria-hidden="true">/</span>
          <strong>{title}</strong>
        </header>
        <main className={styles.content}>{children}</main>
      </div>
    </div>
  );
}
