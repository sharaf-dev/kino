import type { AssumptionsListProps } from "../../review/contract";
import styles from "./DecisionEditor.module.css";

export function AssumptionsList({ rows }: AssumptionsListProps) {
  const assumed = rows.filter(row => row.decision?.action === "assume");
  if (!assumed.length) return null;
  return <details className={styles.assumptions}>
    <summary>Assumptions for client agreement ({assumed.length})</summary>
    <ul>{assumed.map(row => <li key={row.id}><strong>{row.date} · {row.description}</strong>
      <p>{row.decision?.note}</p></li>)}</ul>
  </details>;
}
