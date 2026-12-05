import type { CompanyDirectoryProps } from "../../workspace/contract";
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
          const control = active ? renderEditor?.(company) : renderSwitch?.(company);
          return (
            <details key={company.id} open={active} className={styles.panel}>
              <summary>
                <span>{company.name}</span>
                <small>{company.contactName}</small>
              </summary>
              <div className={styles.content}>
                {control ?? (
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
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}
