"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { EvidenceFile, FallbackEvidence, LineReviewProps, ProofType } from "../../review/contract";
import { formatReviewMoney, reviewProofLabels, reviewWarningLabels } from "./ReviewQueue";
import styles from "./LineReview.module.css";

const fallbackLabels: Record<FallbackEvidence, string> = {
  supplier_copy: "Supplier copy", bank_transfer_record: "Bank transfer record",
  supplier_statement: "Supplier statement", signed_payment_voucher: "Internal payment voucher signed by a director",
};
const proofLabels: Record<ProofType, string> = {
  sales_invoice: "Sales invoice", delivery_order: "Delivery order", supplier_invoice: "Supplier invoice",
  receipt: "Receipt", bill: "Bill", payment_voucher: "Payment voucher", quotation: "Quotation", other: "Other",
};
const decisionLabels = { assume: "Assumed", resolve: "Resolved", dismiss: "Dismissed" };
const dates = new Intl.DateTimeFormat("en-MY", { dateStyle: "medium", timeZone: "UTC" });

function Field({ label, value, confidence }: { label: string; value: ReactNode; confidence?: number }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value ?? "Unknown"}{confidence !== undefined && (
        <small> · {Math.round(confidence * 100)}% confidence{confidence < 0.85 && confidence > 0 ? ", verify" : ""}</small>
      )}</dd>
    </div>
  );
}

function Original({ file, amount, explanation, downloading, onDownload }: {
  file: EvidenceFile;
  amount: string;
  explanation: string | null;
  downloading: boolean;
  onDownload: () => void;
}) {
  const reading = file.reading;
  return (
    <li className={styles.evidence}>
      <h4>{file.filename}</h4>
      <p>{amount}</p>
      {explanation && <p>{explanation}</p>}
      {file.reason && file.reason !== explanation && <p>{file.reason}</p>}
      {reading && (
        <dl>
          <Field label="Document type" value={proofLabels[reading.type]} />
          <Field label="Party" value={reading.party.value} confidence={reading.party.confidence} />
          <Field label="Document number" value={reading.documentNumber.value} confidence={reading.documentNumber.confidence} />
          <Field label="Document date" value={reading.date.value} confidence={reading.date.confidence} />
          <Field label="Document total" value={reading.totalSen.value === null ? null : formatReviewMoney(reading.totalSen.value)}
            confidence={reading.totalSen.confidence} />
          {reading.type === "payment_voucher" && (
            <Field label="Approval signature" value={reading.approvalSignature.value === null ? null
              : reading.approvalSignature.value ? "Detected" : "No signature detected"}
              confidence={reading.approvalSignature.confidence} />
          )}
        </dl>
      )}
      <button type="button" disabled={downloading} onClick={onDownload} aria-label={`Download original ${file.filename}`}>
        {downloading ? "Downloading…" : "Download original"}
      </button>
    </li>
  );
}

export function LineReview({ scope, detail, readOriginal, onClose, children }: LineReviewProps) {
  const headingId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const downloadController = useRef<AbortController | null>(null);
  const [download, setDownload] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { row, linked, candidates, fallbackChoices } = detail;

  useEffect(() => {
    const panel = dialog.current;
    const opener = document.activeElement;
    if (panel && !panel.open) panel.showModal();
    heading.current?.focus();
    return () => {
      downloadController.current?.abort();
      if (panel?.open) panel.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  async function downloadOriginal(fileVersionId: string) {
    downloadController.current?.abort();
    const controller = new AbortController();
    downloadController.current = controller;
    setDownload(fileVersionId);
    setError(null);
    try {
      const result = await readOriginal({ scope, fileVersionId, signal: controller.signal });
      if (controller.signal.aborted) return;
      if (!result.ok) {
        setError(result.error.code === "SIGN_IN_REQUIRED" ? "Sign in to Kino to download this file." : result.error.message);
        return;
      }
      const url = URL.createObjectURL(result.data.body);
      const link = document.createElement("a");
      link.href = url;
      link.download = result.data.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1_000);
    } catch {
      if (!controller.signal.aborted) setError("The original could not be downloaded. Try again.");
    } finally {
      if (!controller.signal.aborted) setDownload(null);
    }
  }

  const allocated = linked.reduce((total, item) => total + item.amountSen, 0);
  const difference = Math.abs(Math.abs(row.amountSen) - allocated);
  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby={headingId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header className={styles.header}>
        <div>
          <h2 id={headingId} ref={heading} tabIndex={-1}>Review transaction</h2>
          <p>{row.description}</p>
        </div>
        <button type="button" onClick={onClose}>Close</button>
      </header>
      <div className={styles.body}>
        <dl className={styles.details}>
          <Field label="Bank date" value={dates.format(new Date(`${row.date}T00:00:00Z`))} />
          <Field label="Reference" value={row.reference || "—"} />
          <Field label="Bank amount" value={formatReviewMoney(row.amountSen, true)} />
          <Field label="Running balance" value={formatReviewMoney(row.balanceSen)} />
          <Field label="Category" value={row.category} />
          <Field label="Evidence status" value={reviewProofLabels[row.proofState]} />
          {row.decision && <Field label="Decision" value={decisionLabels[row.decision.action]} />}
        </dl>
        {row.reasons.length > 0 && <ul className={styles.reasons}>{row.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>}
        {row.note && <p>{row.note}</p>}
        {row.decision?.note && row.decision.note !== row.note && <p>{row.decision.note}</p>}
        {row.decision?.verificationReference && <p>Verification reference {row.decision.verificationReference}</p>}
        {row.warnings.length > 0 && (
          <section className={styles.warnings}>
            <h3>Warnings</h3>
            <ul>{row.warnings.map(({ code, reason }) => <li key={code}><strong>{reviewWarningLabels[code]}</strong> {reason}</li>)}</ul>
          </section>
        )}
        {error && <p role="alert">{error}</p>}
        <section>
          <h3>Linked proof</h3>
          {linked.length === 0 ? <p>No proof is linked to this transaction.</p> : (
            <>
              <p>Allocated {formatReviewMoney(allocated)} · Difference {formatReviewMoney(difference)}</p>
              <ul className={styles.documents}>{linked.map((item) => (
                <Original key={item.fileVersionId} file={item.file}
                  amount={`${formatReviewMoney(item.amountSen)} allocated ${item.origin === "manual" ? "manually" : "automatically"}`}
                  explanation={null} downloading={download === item.fileVersionId}
                  onDownload={() => { void downloadOriginal(item.fileVersionId); }} />
              ))}</ul>
            </>
          )}
        </section>
        {candidates.length > 0 && (
          <section>
            <h3>Candidate evidence</h3>
            <ul className={styles.documents}>{candidates.map((item) => (
              <Original key={item.fileVersionId} file={item.file} amount={`${formatReviewMoney(item.availableSen)} available`}
                explanation={item.reason} downloading={download === item.fileVersionId}
                onDownload={() => { void downloadOriginal(item.fileVersionId); }} />
            ))}</ul>
          </section>
        )}
        {fallbackChoices.length > 0 && (
          <section><h3>Other evidence to request</h3>
            <ul className={styles.reasons}>{fallbackChoices.map((choice) => <li key={choice}>{fallbackLabels[choice]}</li>)}</ul>
          </section>
        )}
        {children}
      </div>
    </dialog>
  );
}
