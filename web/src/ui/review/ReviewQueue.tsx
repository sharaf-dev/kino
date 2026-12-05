"use client";

import { ChevronDown, TriangleAlert, CircleCheck, Search } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { ProofState, QueueCategory, ReviewQueueProps, ReviewRow, WarningCode } from "../../review/contract";
import styles from "./ReviewQueue.module.css";

export const reviewProofLabels: Record<ProofState, string> = {
  matched: "Matched", partly_matched: "Partly matched", missing_proof: "Missing proof",
  no_proof_expected: "No proof expected", provisional: "Provisional",
};
export const reviewWarningLabels: Record<WarningCode, string> = {
  possible_duplicate: "Possible duplicate", amount_mismatch: "Amount mismatch",
  unsigned_voucher: "Unsigned voucher", unusually_large: "Unusually large",
};
const categories: Record<QueueCategory, string> = {
  flagged: "Flagged", missing_proof: "Missing proof", payment_purpose: "Payment purpose",
};
const decisionLabels = { assume: "Assumed", dismiss: "Dismissed", resolve: "Resolved" };
const amountFormatter = new Intl.NumberFormat("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateFormatter = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export function formatReviewMoney(sen: number, showSign = false) {
  const sign = sen < 0 ? "−" : sen > 0 && showSign ? "+" : "";
  return `${sign}RM ${amountFormatter.format(Math.abs(sen) / 100)}`;
}

type View = "attention" | "clear" | "all";
type CategoryFilter = QueueCategory | "all" | "matched" | "assumed";
type Selection = { view: View; category: CategoryFilter };
type QueueProps = ReviewQueueProps & { toolbar?: ReactNode; subtitle?: ReactNode };

const attention: Selection = { view: "attention", category: "all" };
const views: { id: View; label: string }[] = [
  { id: "attention", label: "Needs attention" },
  { id: "clear", label: "Clear" },
  { id: "all", label: "All transactions" },
];
const pageSize = 15;

function searchText(value: string) {
  return value.toLowerCase().replaceAll(",", "").replaceAll("−", "-").replace(/\s+/g, " ").trim();
}

function isVisible(row: ReviewRow, selection: Selection, query: string) {
  if (selection.view === "attention" && !row.reviewCategory) return false;
  if (selection.view === "clear" && row.reviewCategory) return false;
  if (selection.category === "matched" && row.proofState !== "matched") return false;
  if (selection.category === "assumed" && row.decision?.action !== "assume") return false;
  if (selection.category in categories && row.reviewCategory !== selection.category) return false;
  const amount = amountFormatter.format(Math.abs(row.amountSen) / 100);
  return !query || [
    row.description, row.reference, formatReviewMoney(row.amountSen, true), amount,
    `${row.amountSen < 0 ? "-" : "+"}${amount}`,
    ...row.warnings.map(({ code }) => reviewWarningLabels[code]),
  ].some((value) => searchText(value).includes(query));
}

function rowStatus(row: ReviewRow) {
  if (row.decision?.action === "assume") return { label: decisionLabels.assume, className: styles.assumed };
  if (row.decision) return { label: decisionLabels[row.decision.action], className: styles.matched };
  if (row.reviewCategory === "flagged") return { label: categories.flagged, className: styles.flagged };
  if (row.reviewCategory === "payment_purpose") return { label: categories.payment_purpose, className: styles.missing };
  const tone = row.proofState === "matched" ? styles.matched
    : row.proofState === "missing_proof" || row.proofState === "partly_matched" ? styles.missing : styles.neutral;
  return { label: reviewProofLabels[row.proofState], className: tone };
}

export function ReviewQueue({ rows, summary, onReview, toolbar, subtitle }: QueueProps) {
  const [selection, setSelection] = useState<Selection>(attention);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);

  const query = searchText(search);
  const visible = rows.filter((row) => isVisible(row, selection, query)).sort((left, right) =>
    Number(right.reviewCategory !== null) - Number(left.reviewCategory !== null)
    || left.date.localeCompare(right.date) || left.ordinal - right.ordinal);
  const lastPage = Math.max(0, Math.ceil(visible.length / pageSize) - 1);
  const currentPage = Math.min(page, lastPage);
  const first = currentPage * pageSize;
  const currentRows = visible.slice(first, first + pageSize);

  function select(next: Selection) {
    setSelection(next);
    setPage(0);
  }

  function selectCategory(category: CategoryFilter) {
    const view = category === "matched" || category === "assumed" ? "all"
      : category === "all" ? selection.view : "attention";
    select({ view, category });
  }

  return (
    <section className={styles.review} aria-label="Review completeness and transaction queue">
      <section className={styles.complete} aria-label="Completeness">
        <div>
          <h2><CircleCheck size={18} aria-hidden="true" />Month completeness</h2>
          <p>{summary.total} total transactions</p>
          <progress max={100} value={summary.percentComplete} aria-label="Month completeness" />
        </div>
        <p className={styles.completeNumber}><strong>{summary.percentComplete}%</strong><span>Complete</span></p>
      </section>
      <div className={styles.cards} aria-label="Transaction counts" role="group">
        <button type="button" onClick={() => select({ view: "clear", category: "all" })} aria-pressed={selection.view === "clear"}>
          <span><CircleCheck size={17} aria-hidden="true" />Clear</span><strong>{summary.clear}</strong><small>These transactions need no further review.</small>
        </button>
        <button type="button" onClick={() => select(attention)} aria-pressed={selection.view === "attention"}>
          <span><TriangleAlert size={17} aria-hidden="true" />Needs attention</span><strong>{summary.needsAttention}</strong><small>Review missing proof, flagged transactions or unclear payment purposes.</small>
        </button>
      </div>
      <section className={styles.queue} aria-label="Transactions">
        <header className={styles.panelHead}>
          <div>
            <h2>Transaction review</h2>
            {subtitle && <div className={styles.subtitle}>{subtitle}</div>}
          </div>
          {toolbar && <div className={styles.toolbar}>{toolbar}</div>}
        </header>
        <div className={styles.controls}>
          <div className={styles.viewRow}>
            <div className={styles.show}>
              <span>Show</span>
              <div className={styles.views} role="group" aria-label="Transaction view">
                {views.map(({ id, label }) => (
                  <button type="button" key={id} aria-pressed={selection.view === id}
                    onClick={() => select({ view: id, category: "all" })}>
                    {label}{id === "attention" && <span className={styles.badge}>{summary.needsAttention}</span>}
                  </button>
                ))}
              </div>
            </div>
            <label className={styles.search}>
              <Search size={15} aria-hidden="true" />
              <input type="search" aria-label="Search transactions" placeholder="Search transactions"
                value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} />
            </label>
          </div>
          <div className={styles.categoryRow}>
            <label className={styles.field}>
              <span>Category</span>
              <span className={styles.selectWrap}>
                <select value={selection.category} onChange={(event) => selectCategory(event.target.value as CategoryFilter)}>
                  <option value="all">All categories</option>
                  <option value="flagged">{categories.flagged} ({summary.flagged})</option>
                  <option value="missing_proof">{categories.missing_proof} ({summary.missingProof})</option>
                  <option value="payment_purpose">{categories.payment_purpose}</option>
                  <option value="matched">Matched ({summary.matched})</option>
                  <option value="assumed">Assumed ({summary.assumed})</option>
                </select>
                <ChevronDown size={16} aria-hidden="true" />
              </span>
            </label>
          </div>
          <p className={styles.results} role="status">
            {selection.view === "attention"
              ? `${visible.length} ${visible.length === 1 ? "transaction needs" : "transactions need"} review`
              : `${visible.length} ${visible.length === 1 ? "result" : "results"}`}
          </p>
          {selection.category === "matched" && <p className={styles.filterNote}>Fully matched, including flagged payments.</p>}
          {selection.category === "assumed" && <p className={styles.filterNote}>A current assumption has been recorded.</p>}
        </div>
        {!currentRows.length ? <p className={styles.empty}>No transactions match this view.</p> : (
          <div className={styles.tableWrap}>
            <table>
              <thead><tr>
                <th scope="col">Date</th><th scope="col">Transaction</th><th scope="col">Amount (RM)</th>
                <th scope="col">Status</th><th scope="col">Review reason</th><th scope="col">Action</th>
              </tr></thead>
              <tbody>
                {currentRows.map((row) => {
                  const status = rowStatus(row);
                  const date = dateFormatter.format(new Date(`${row.date}T00:00:00Z`));
                  const reason = row.note ?? row.warnings.map(({ code }) => reviewWarningLabels[code]).join(" · ");
                  return (
                    <tr key={row.id}>
                      <td><time dateTime={row.date}>{date}</time></td>
                      <td><strong>{row.description}</strong>{row.reference && <small>{row.reference}</small>}</td>
                      <td className={row.amountSen > 0 ? styles.positive : styles.money}>
                        {row.amountSen < 0 ? "−" : "+"}{amountFormatter.format(Math.abs(row.amountSen) / 100)}
                      </td>
                      <td><span className={`${styles.rowStatus} ${status.className}`}>{status.label}</span></td>
                      <td>{reason || row.reasons[0] || "—"}</td>
                      <td><button type="button" className={styles.reviewLink} onClick={() => onReview(row.id)}
                        aria-label={`Review ${row.description} on ${date}`}>Review</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <footer className={styles.footer}>
          <span>{currentRows.length ? `Showing ${first + 1}–${first + currentRows.length} of ${visible.length}` : "0 transactions"}</span>
          {lastPage > 0 && (
            <div className={styles.pagination} aria-label="Transaction pages">
              <button type="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
              <button type="button" disabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)}>Next</button>
            </div>
          )}
        </footer>
      </section>
    </section>
  );
}
