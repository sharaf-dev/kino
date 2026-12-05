"use client";

import { usePathname } from "next/navigation";
import { Shield } from "lucide-react";
import type { ReactNode } from "react";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger,
} from "../../../components/ui/dialog";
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
          <nav className={styles.crumb} aria-label="Breadcrumb">
            <span>Workspace</span>
            <span className={styles.divider} aria-hidden="true">/</span>
            <strong aria-current="page">{title}</strong>
          </nav>
          <Dialog>
            <DialogTrigger asChild>
              <button className={styles.demoButton} type="button">
                <Shield size={16} aria-hidden="true" />
                Privacy preview
              </button>
            </DialogTrigger>
            <DialogContent showCloseButton={false}>
              <DialogTitle>Synthetic demo data</DialogTitle>
              <DialogDescription>
                Use synthetic company details, bank statements and supporting documents in this workspace.
              </DialogDescription>
              <DialogClose asChild>
                <button className={styles.demoButton} type="button">Close</button>
              </DialogClose>
            </DialogContent>
          </Dialog>
        </header>
        <main className={styles.content}>{children}</main>
      </div>
    </div>
  );
}
