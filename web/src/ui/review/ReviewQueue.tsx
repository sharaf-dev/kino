"use client";

import { useState } from "react";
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
const dateFormatter = new Intl.DateTimeFormat("en-MY", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function formatReviewMoney(sen: number, showSign = false) {
  const sign = sen < 0 ? "−" : sen > 0 && showSign ? "+" : "";
  return `${sign}RM ${amountFormatter.format(Math.abs(sen) / 100)}`;
}

type Selection = {
  view: "attention" | "all" | "matched" | "assumed";
  category: QueueCategory | "all";
};
const attention: Selection = { view: "attention", category: "all" };
const pageSize = 15;

const tiles = [
  { key: "matched", label: "Matched", explanation: "Fully matched, including flagged payments.", selection: { view: "matched", category: "all" } },
  { key: "missingProof", label: "Missing proof", explanation: "Open with missing, partial or ambiguous proof.", selection: { view: "attention", category: "missing_proof" } },
  { key: "flagged", label: "Flagged", explanation: "Fully matched with a warning still open.", selection: { view: "attention", category: "flagged" } },
  { key: "assumed", label: "Assumed", explanation: "A current assumption has been recorded.", selection: { view: "assumed", category: "all" } },
] as const;

function searchText(value: string) {
  return value.toLowerCase().replaceAll(",", "").replaceAll("−", "-").replace(/\s+/g, " ").trim();
}

function isVisible(row: ReviewRow, selection: Selection, query: string) {
  if (selection.view === "attention" && !row.reviewCategory) return false;
  if (selection.view === "matched" && row.proofState !== "matched") return false;
  if (selection.view === "assumed" && row.decision?.action !== "assume") return false;
  if (selection.category !== "all" && row.reviewCategory !== selection.category) return false;
  const amount = amountFormatter.format(Math.abs(row.amountSen) / 100);
  return !query || [
    row.description, row.reference, formatReviewMoney(row.amountSen, true), amount,
    `${row.amountSen < 0 ? "-" : "+"}${amount}`,
    ...row.warnings.map(({ code }) => reviewWarningLabels[code]),
  ].some((value) => searchText(value).includes(query));
}

export function ReviewQueue({ rows, summary, onReview }: ReviewQueueProps) {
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

  return (
    <section className={styles.review} aria-label="Review completeness and transaction queue">
      <section className={styles.complete} aria-label="Completeness">
        <div className={styles.completeHeading}>
          <h2>Month completeness</h2>
          <strong>{summary.percentComplete}% complete</strong>
        </div>
        <progress max={100} value={summary.percentComplete} aria-label="Month completeness" />
        <dl>
          <div><dt>Total</dt><dd>{summary.total}</dd></div>
          <div><dt>Clear</dt><dd>{summary.clear}</dd></div>
          <div><dt>Needs attention</dt><dd>{summary.needsAttention}</dd></div>
        </dl>
      </section>
      <div className={styles.tiles} aria-label="Evidence summaries" role="group">
        {tiles.map(({ key, label, explanation, selection: target }) => (
          <button type="button" key={key} onClick={() => select(target)}
            aria-pressed={selection.view === target.view && selection.category === target.category}>
            <span>{label}</span><strong>{summary[key]}</strong><small>{explanation}</small>
          </button>
        ))}
      </div>
      <section className={styles.queue} aria-label="Transactions">
        <div className={styles.controls}>
          <div className={styles.views} role="group" aria-label="Transaction view">
            <button type="button" aria-pressed={selection.view === "attention"} onClick={() => select(attention)}>
              Needs attention <span className={styles.badge}>{summary.needsAttention}</span>
            </button>
            <button type="button" aria-pressed={selection.view === "all"} onClick={() => select({ view: "all", category: "all" })}>
              All transactions
            </button>
          </div>
          {(selection.view === "attention" || selection.view === "all") && (
            <label className={styles.field}>
              <span>Category</span>
              <select value={selection.category} onChange={(event) => select({ ...selection, category: event.target.value as Selection["category"] })}>
                <option value="all">All categories</option>
                <option value="flagged">{categories.flagged}</option>
                <option value="missing_proof">{categories.missing_proof}</option>
                <option value="payment_purpose">{categories.payment_purpose}</option>
              </select>
            </label>
          )}
          <label className={styles.field}>
            <span>Search transactions</span>
            <input type="search" value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} />
          </label>
        </div>
        <p className={styles.results} role="status">{visible.length} {visible.length === 1 ? "result" : "results"}</p>
        {!currentRows.length ? <p className={styles.empty}>No transactions in this view.</p> : (
          <div className={styles.tableWrap}>
            <table>
              <thead><tr>
                <th scope="col">Date</th><th scope="col">Transaction</th><th scope="col" className={styles.money}>Amount</th>
                <th scope="col">Status</th><th scope="col">Review reason</th><th scope="col">Action</th>
              </tr></thead>
              <tbody>
                {currentRows.map((row) => (
                  <tr key={row.id}>
                    <td><time dateTime={row.date}>{dateFormatter.format(new Date(`${row.date}T00:00:00Z`))}</time></td>
                    <td><strong>{row.description}</strong>{row.reference && <small>{row.reference}</small>}</td>
                    <td className={styles.money}>{formatReviewMoney(row.amountSen, true)}</td>
                    <td>
                      <span className={row.reviewCategory ? styles.attention : styles.settled}>
                        {row.decision ? decisionLabels[row.decision.action] : reviewProofLabels[row.proofState]}
                      </span>
                    </td>
                    <td>
                      {[...new Set([
                        ...(row.note ? [row.note] : []),
                        ...row.warnings.map(({ code }) => reviewWarningLabels[code]),
                        ...(!row.note && row.warnings.length === 0 ? row.reasons.slice(0, 1) : []),
                      ])].join(" · ") || "—"}
                    </td>
                    <td><button type="button" onClick={() => onReview(row.id)} aria-label={`Review ${row.description}`}>Review</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {lastPage > 0 && (
          <div className={styles.pagination} aria-label="Transaction pages">
            <button type="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
            <span>{first + 1}–{first + currentRows.length} of {visible.length}</span>
            <button type="button" disabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)}>Next</button>
          </div>
        )}
      </section>
    </section>
  );
}
