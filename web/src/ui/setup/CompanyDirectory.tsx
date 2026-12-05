"use client";

import type { CompanyDirectoryProps } from "../../workspace/contract";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import styles from "./CompanyDirectory.module.css";

export function CompanyDirectory({
  snapshot,
  addControl,
  renderEditor,
  renderSwitch,
}: CompanyDirectoryProps) {
  return (
    <section className={styles.directory}>
      <header className={styles.header}>
        <div>
          <h1>Company setup</h1>
          <p>Manage companies and their primary contacts.</p>
        </div>
        {addControl}
      </header>

      <div className={styles.panels}>
        {snapshot.companies.map((company) => {
          const active = company.id === snapshot.selection.companyId;
          const editor = active ? renderEditor?.(company) : undefined;
          return (
            <details key={company.id} open={active} className={styles.panel}>
              <summary tabIndex={0}>
                <span>{company.name}</span>
                <small>{company.contactName}</small>
              </summary>
              <div className={styles.content}>
                {editor ?? (
                  <dl className={styles.profile}>
                    <div>
                      <dt>Email</dt>
                      <dd>{company.email ?? "—"}</dd>
                    </div>
                    <div>
                      <dt>Phone number</dt>
                      <dd>{company.phone ?? "—"}</dd>
                    </div>
                  </dl>
                )}
                {!active && renderSwitch?.(company)}
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}

export function WorkspaceCompanyDirectory({
  addControl,
  renderEditor,
}: Pick<CompanyDirectoryProps, "addControl" | "renderEditor">) {
  const { snapshot, actions } = useWorkspace();

  async function switchCompany(companyId: string, button: HTMLButtonElement) {
    const summary = button.closest("details")?.querySelector("summary");
    const hadFocus = document.activeElement === button;
    const result = await actions.select(companyId);
    if (result.ok && hadFocus && (
      document.activeElement === button ||
      (!button.isConnected && document.activeElement === document.body)
    )) {
      summary?.focus();
    }
  }

  return (
    <CompanyDirectory
      snapshot={snapshot}
      addControl={addControl}
      renderEditor={renderEditor}
      renderSwitch={(company) => (
        <button
          className={styles.switchCompany}
          type="button"
          onClick={(event) => { void switchCompany(company.id, event.currentTarget); }}
        >
          Switch to company
        </button>
      )}
    />
  );
}
