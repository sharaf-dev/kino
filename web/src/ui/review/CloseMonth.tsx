"use client";

import { useState } from "react";
import type { ReviewToolsProps } from "./ReviewTools";
import { errorMessage } from "./ReviewTools";

const blockers = {
  EMPTY_STATEMENT: "Import a statement before signing off.",
  CHECKS_PENDING: "Finish the remaining checks before signing off.",
  OPEN_LINES: "Decide the remaining transactions before signing off.",
  MONTH_LOCKED: "This month is signed off.",
};

export function CloseMonth({ snapshot, client, onRevisionChange }: ReviewToolsProps) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const reason = snapshot.allowedActions.signOffBlockedBy;
  async function signOff() {
    if (busy || !snapshot.allowedActions.signOff || !window.confirm("Sign off this month? The statement, proof, decisions and client request will become read-only.")) return;
    setError("");
    setBusy(true);
    try {
      const result = await client.signOff({ scope: snapshot, idempotencyKey: crypto.randomUUID(),
        input: { confirmed: true, expectedRevision: snapshot.revision } });
      if (!result.ok) setError(errorMessage(result.error));
      onRevisionChange(result.ok ? result.data : { revision: snapshot.revision });
    } finally {
      setBusy(false);
    }
  }
  async function download() {
    setError("");
    const result = await client.exportCsv({ scope: snapshot });
    if (!result.ok) { setError(errorMessage(result.error)); return; }
    const url = URL.createObjectURL(result.data.body);
    const a = document.createElement("a"); a.href = url; a.download = result.data.filename;
    document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
  return <section aria-label="Month close" className="rounded-xl border bg-white p-4">
    <div className="flex flex-wrap items-center gap-3">
      {snapshot.signedAt ? <strong>Month signed off</strong> : <button type="button" disabled={busy || !snapshot.allowedActions.signOff}
        className="rounded-md bg-emerald-800 px-4 py-2 font-semibold text-white disabled:opacity-50" onClick={() => void signOff()}>
        {busy ? "Signing off…" : "Sign off month"}</button>}
      <button type="button" disabled={!snapshot.allowedActions.export} className="rounded-md border px-4 py-2 font-semibold disabled:opacity-50" onClick={() => void download()}>Export CSV</button>
    </div>
    {!snapshot.signedAt && reason && <p className="mt-2 text-sm text-slate-700">{blockers[reason]}</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
