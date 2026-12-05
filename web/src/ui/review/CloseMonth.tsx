"use client";

import { CircleCheck, Download, LockKeyhole } from "lucide-react";
import { useId, useState } from "react";
import type { ReviewToolsProps } from "./ReviewTools";
import { errorMessage } from "./ReviewTools";
import styles from "./ReviewPage.module.css";

const blockers = {
  EMPTY_STATEMENT: "Import a statement before signing off.",
  CHECKS_PENDING: "Finish the remaining checks before signing off.",
  OPEN_LINES: "Decide the remaining transactions before signing off.",
  MONTH_LOCKED: "This month is signed off.",
};

export function CloseMonth({ snapshot, client, onRevisionChange }: ReviewToolsProps) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [tooltipDismissed, setTooltipDismissed] = useState(false);
  const reasonId = useId();
  const { signOff: canSign, signOffBlockedBy: reason } = snapshot.allowedActions;
  async function signOff() {
    if (busy || !canSign || !window.confirm("Sign off this month? The statement, proof, decisions and client request will become read-only.")) return;
    setError("");
    setBusy(true);
    try {
      const result = await client.signOff({ scope: snapshot, idempotencyKey: crypto.randomUUID(),
        input: { confirmed: true, expectedRevision: snapshot.revision } });
      if (!result.ok) setError(errorMessage(result.error));
      onRevisionChange(result.ok ? result.data : { revision: snapshot.revision });
    } catch {
      setError("The month could not be signed off. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function download() {
    setError("");
    try {
      const result = await client.exportCsv({ scope: snapshot });
      if (!result.ok) { setError(errorMessage(result.error)); return; }
      const url = URL.createObjectURL(result.data.body);
      const link = document.createElement("a");
      link.href = url;
      link.download = result.data.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch {
      setError("The CSV could not be downloaded. Try again.");
    }
  }

  return <>
    <button type="button" disabled={!snapshot.allowedActions.export} className={styles.button} onClick={() => void download()}>
      <Download size={16} aria-hidden="true" /> Export CSV
    </button>
    {snapshot.signedAt ? <span className={styles.signed}>
      <CircleCheck size={16} aria-hidden="true" /> Signed off
    </span> : <div className={styles.signOff} data-tooltip-dismissed={tooltipDismissed || undefined}
      onMouseEnter={() => setTooltipDismissed(false)}>
      <button type="button" aria-disabled={busy || !canSign} aria-describedby={reason ? reasonId : undefined}
        className={`${styles.button} ${styles.primary}`}
        onFocus={() => setTooltipDismissed(false)}
        onKeyDown={(event) => { if (event.key === "Escape") setTooltipDismissed(true); }}
        onClick={() => void signOff()}>
        <LockKeyhole size={15} aria-hidden="true" /> {busy ? "Signing off…" : "Sign off"}
      </button>
      {reason && <span id={reasonId} className={styles.tooltip} role="tooltip">{blockers[reason]}</span>}
    </div>}
    {error && <p role="alert" className={styles.toolbarError}>{error}</p>}
  </>;
}
