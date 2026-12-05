import { CalendarDays, Files, List } from "lucide-react";
import type { ReviewLandingProps } from "../../workspace/contract";
import styles from "./ReviewLanding.module.css";

const monthNames = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function ReviewLanding({ snapshot }: ReviewLandingProps) {
  const { companies, selection, summary } = snapshot;
  const company = companies.find(({ id }) => id === selection.companyId);
  const [year, month] = selection.period.split("-");
  const monthName = monthNames[Number(month) - 1];

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <time className={styles.period} dateTime={selection.period}>
          <CalendarDays aria-hidden="true" size={16} />
          {monthName ? `${monthName} ${year}` : selection.period}
        </time>
        <h1>Month-end review</h1>
        {company && <p>{company.name}</p>}
      </header>
      <dl className={styles.metrics}>
        <div className={styles.metric}>
          <dt><List aria-hidden="true" size={18} />Transactions</dt>
          <dd>{summary.transactionCount.toLocaleString("en")}</dd>
        </div>
        <div className={styles.metric}>
          <dt><Files aria-hidden="true" size={18} />Supporting documents</dt>
          <dd>{summary.supportingDocumentCount.toLocaleString("en")}</dd>
        </div>
      </dl>
    </section>
  );
}
