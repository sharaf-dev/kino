"use client";

import { Files, List } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReviewClient, ReviewErrorResponse, ReviewScope, ReviewSnapshot, RevisionReceipt } from "../../review/contract";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import styles from "../workspace/ReviewLanding.module.css";
import { CloseMonth } from "./CloseMonth";
import { RequestAction } from "./RequestAction";
import { ReviewTools } from "./ReviewTools";
import { UploadPanel } from "./UploadPanel";
import { createReviewClient } from "./client";
import { useReviewProgress } from "./useReviewProgress";

const months = Array.from({ length: 12 }, (_, index) => ({
  value: String(index + 1).padStart(2, "0"),
  label: new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2026, index, 1))),
}));

function message(error: ReviewErrorResponse["error"]) {
  return error.code === "SIGN_IN_REQUIRED" ? "Sign in to Kino to continue." : error.message;
}

export function ReviewPage({ client }: { client?: ReviewClient }) {
  const { snapshot, actions } = useWorkspace();
  const transport = useMemo(() => client ?? createReviewClient(), [client]);
  const { companyId, period } = snapshot.selection;
  const companyName = snapshot.companies.find(({ id }) => id === companyId)?.name;
  return <CompanyMonth key={JSON.stringify([companyId, period])} scope={{ companyId, period }}
    companyName={companyName} client={transport} refreshWorkspace={actions.read} />;
}

function CompanyMonth({ scope: { companyId, period }, companyName, client, refreshWorkspace }: {
  scope: ReviewScope;
  companyName?: string;
  client: ReviewClient;
  refreshWorkspace: () => Promise<unknown>;
}) {
  const [selectedYear, selectedMonth] = period.split("-");
  const [year, setYear] = useState(selectedYear);
  const [month, setMonth] = useState(selectedMonth);
  const [selectionError, setSelectionError] = useState<string>();
  const [changingPeriod, setChangingPeriod] = useState(false);
  const [loadError, setLoadError] = useState<string>();
  const [review, setReview] = useState<ReviewSnapshot>();
  const request = useRef<AbortController | null>(null);
  const active = useRef(false);
  const minimumRevision = useRef(0);
  const refresh = useCallback(async (receipt?: RevisionReceipt) => {
    if (!active.current) return;
    if (receipt) minimumRevision.current = Math.max(minimumRevision.current, receipt.revision);
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const result = await client.read({ scope: { companyId, period }, signal: controller.signal });
    if (controller.signal.aborted) return;
    if (!result.ok) {
      setLoadError(message(result.error));
      if (result.error.code === "SIGN_IN_REQUIRED") void refreshWorkspace();
      return;
    }
    if (result.data.companyId !== companyId || result.data.period !== period || result.data.revision < minimumRevision.current) return;
    setLoadError(undefined);
    minimumRevision.current = result.data.revision;
    setReview(result.data);
  }, [client, companyId, period, refreshWorkspace]);

  useEffect(() => {
    active.current = true;
    const start = setTimeout(() => { void refresh(); }, 0);
    return () => {
      clearTimeout(start);
      active.current = false;
      request.current?.abort();
    };
  }, [refresh]);

  async function selectPeriod() {
    const next = `${year}-${month}`;
    if (!/^(?!0000)[0-9]{4}$/.test(year) || next === period || changingPeriod) return;
    setSelectionError(undefined);
    setChangingPeriod(true);
    try {
      const result = await client.select({ companyId, period: next });
      if (!active.current) return;
      if (!result.ok) setSelectionError(message(result.error));
      if (result.ok || result.error.code === "SELECTION_CHANGED" || result.error.code === "SIGN_IN_REQUIRED") {
        await refreshWorkspace();
      }
    } finally {
      if (active.current) setChangingPeriod(false);
    }
  }

  const reloadAfterMutation = useCallback((receipt: RevisionReceipt) => {
    void refresh(receipt);
    void refreshWorkspace();
  }, [refresh, refreshWorkspace]);

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <h1>Month-end review</h1>
        <p>{review?.company.name ?? companyName} · CIMB bank statement</p>
      </header>
      <form className="mb-5 flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); void selectPeriod(); }}>
        <label className="grid gap-1 text-sm font-medium">
          Month
          <select className="rounded-md border bg-white p-2" value={month} onChange={(event) => setMonth(event.target.value)} disabled={changingPeriod}>
            {months.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Year
          <input className="w-24 rounded-md border bg-white p-2" value={year} onChange={(event) => setYear(event.target.value)}
            pattern="[0-9]{4}" inputMode="numeric" maxLength={4} required disabled={changingPeriod} />
        </label>
        <button type="submit" className="rounded-md border bg-white px-3 py-2 text-sm font-medium disabled:opacity-50"
          disabled={changingPeriod || `${year}-${month}` === period}>
          Apply period
        </button>
      </form>
      {selectionError && <p role="alert">{selectionError}</p>}
      {loadError && <p role="alert">{loadError} <button type="button" onClick={() => { void refresh(); }}>Retry</button></p>}
      {review ? (
        <ActiveReview snapshot={review} client={client} onRevisionChange={reloadAfterMutation} />
      ) : !loadError && <p role="status">Loading review…</p>}
    </section>
  );
}

function ActiveReview({ snapshot, client, onRevisionChange }: {
  snapshot: ReviewSnapshot;
  client: ReviewClient;
  onRevisionChange: (receipt: RevisionReceipt) => void;
}) {
  const { progress, error } = useReviewProgress({
    scope: snapshot,
    initialProgress: snapshot.checks,
    advanceChecks: client.advanceChecks,
    onRevisionChange,
    enabled: !snapshot.signedAt,
    processRecompute: true,
  });
  const proofCount = snapshot.files.filter(({ kind }) => kind === "proof").length;
  return (
    <div className="grid gap-4">
      {!snapshot.rows.length && <dl className={styles.metrics}>
        <div className={styles.metric}>
          <dt><List aria-hidden="true" size={18} />Transactions</dt><dd>{snapshot.summary.total}</dd>
        </div>
        <div className={styles.metric}>
          <dt><Files aria-hidden="true" size={18} />Supporting documents</dt><dd>{proofCount}</dd>
        </div>
      </dl>}
      {error && <p role="status">{message(error)}</p>}
      {snapshot.rows.length > 0 ? <details className="rounded-xl border border-emerald-100 bg-white p-4">
        <summary className="cursor-pointer font-semibold text-emerald-950">
          {snapshot.signedAt ? "Inspect files" : "Upload or inspect files"} · {proofCount} supporting documents
        </summary>
        <UploadPanel snapshot={{ ...snapshot, checks: progress }} commands={client} onRevisionChange={onRevisionChange} />
      </details> : <UploadPanel snapshot={{ ...snapshot, checks: progress }} commands={client} onRevisionChange={onRevisionChange} />}
      {snapshot.statement && <p className="text-sm text-slate-700">
        {snapshot.statement.filename} · Balance reconciled · Closing RM {(snapshot.statement.closingBalanceSen / 100).toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
      </p>}
      {progress.pending > 0 && <p role="status">Checking files and transactions… {progress.pending} pending.</p>}
      {(snapshot.rows.length > 0 || snapshot.draftAvailable) && <RequestAction snapshot={snapshot} client={client} onRevisionChange={onRevisionChange} />}
      <ReviewTools snapshot={snapshot} client={client} onRevisionChange={onRevisionChange} />
      {snapshot.statement && <CloseMonth snapshot={snapshot} client={client} onRevisionChange={onRevisionChange} />}
    </div>
  );
}
