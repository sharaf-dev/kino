"use client";

import { CalendarDays, ChevronDown, FolderOpen, Upload } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { CheckProgress, ReviewClient, ReviewErrorResponse, ReviewScope, ReviewSnapshot, RevisionReceipt } from "../../review/contract";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import styles from "./ReviewPage.module.css";
import { CloseMonth } from "./CloseMonth";
import { ReviewTools } from "./ReviewTools";
import { UploadPanel } from "./UploadPanel";
import { createReviewClient } from "./client";
import { useReviewProgress } from "./useReviewProgress";

const months = Array.from({ length: 12 }, (_, index) => ({
  value: String(index + 1).padStart(2, "0"),
  label: new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2026, index, 1))),
}));


const emptyProgress: CheckProgress = {
  revision: 0, pending: 0, completed: 0, failed: 0, total: 0,
  currentFilenames: [], provisional: false, items: [],
};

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
  const [cleanedRevision, setCleanedRevision] = useState<number>();
  const [showFiles, setShowFiles] = useState(false);
  const fileButton = useRef<HTMLButtonElement>(null);
  const fileMenu = useRef<HTMLDivElement>(null);
  const fileMenuId = useId();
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

  async function selectPeriod(nextYear: string, nextMonth: string) {
    const next = `${nextYear}-${nextMonth}`;
    if (next === period || changingPeriod) return;
    if (!/^(?!0000)[0-9]{4}$/.test(nextYear)) {
      setSelectionError("Enter a year from 0001 to 9999.");
      return;
    }
    setSelectionError(undefined);
    setShowFiles(false);
    setChangingPeriod(true);
    try {
      const result = await client.select({ companyId, period: next });
      if (!active.current) return;
      if (!result.ok) setSelectionError(message(result.error));
      if (result.ok || result.error.code === "SELECTION_CHANGED" || result.error.code === "SIGN_IN_REQUIRED") {
        await refreshWorkspace();
      }
    } catch {
      if (active.current) setSelectionError("The period could not be changed. Try again.");
    } finally {
      if (active.current) setChangingPeriod(false);
    }
  }

  const reloadAfterMutation = useCallback((receipt: RevisionReceipt) => {
    void refresh(receipt);
    void refreshWorkspace();
  }, [refresh, refreshWorkspace]);

  const { progress, error } = useReviewProgress({
    scope: { companyId, period },
    initialProgress: review?.checks ?? emptyProgress,
    advanceChecks: client.advanceChecks,
    onRevisionChange: reloadAfterMutation,
    enabled: !!review && !review.signedAt,
    processRecompute: true,
  });

  useEffect(() => {
    if (!showFiles) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Element && !fileMenu.current?.contains(event.target)
        && !event.target.closest('[role="dialog"]')) setShowFiles(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [showFiles]);

  const hasRows = !!review?.rows.length;
  const signed = !!review?.signedAt;
  const monthLabel = months.find(({ value }) => value === selectedMonth)?.label;
  const periodChanged = `${year}-${month}` !== period;
  const currentReviewVisible = !periodChanged && !changingPeriod;

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <form className={styles.period} onSubmit={(event) => { event.preventDefault(); void selectPeriod(year, month); }}>
            <CalendarDays size={16} aria-hidden="true" />
            <label htmlFor="review-month">Month</label>
            <select id="review-month" className={styles.month} aria-label="Month" value={month} disabled={changingPeriod}
              onChange={(event) => { setMonth(event.target.value); void selectPeriod(year, event.target.value); }}>
              {months.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
            <label htmlFor="review-year">Year</label>
            <input id="review-year" className={styles.year} aria-label="Year" value={year} disabled={changingPeriod}
              onChange={(event) => { const value = event.target.value; setYear(value); setSelectionError(undefined);
                if (/^(?!0000)[0-9]{4}$/.test(value)) void selectPeriod(value, month); }}
              pattern="[0-9]{4}" inputMode="numeric" maxLength={4} required />
            {periodChanged && !changingPeriod && <button className={styles.apply} type="submit" disabled={changingPeriod}>
              {changingPeriod ? "Applying…" : "Apply period"}
            </button>}
          </form>
          <h1>Month-end review</h1>
          <p>{review?.company.name ?? companyName} · CIMB business account</p>
        </div>
        {currentReviewVisible && review && <div className={styles.toolbar} role="group" aria-label="Review actions">
          <div className={styles.fileControl} ref={fileMenu}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || event.defaultPrevented || !showFiles
                || !event.currentTarget.contains(event.target as Node)) return;
              event.preventDefault();
              setShowFiles(false);
              fileButton.current?.focus();
            }}>
            <button ref={fileButton} type="button" className={styles.button} disabled={changingPeriod}
              aria-expanded={showFiles} aria-controls={fileMenuId}
              onClick={() => setShowFiles((open) => !open)}>
              {signed ? <FolderOpen size={16} aria-hidden="true" /> : <Upload size={16} aria-hidden="true" />}
              {signed ? "Inspect files" : "Upload files"}
              <ChevronDown size={13} aria-hidden="true" />
            </button>
            <div className={styles.filePopover} id={fileMenuId} hidden={!showFiles}>
              <UploadPanel snapshot={{ ...review, checks: progress }} commands={client}
                onRevisionChange={reloadAfterMutation} />
            </div>
          </div>
          <CloseMonth snapshot={review} client={client} onRevisionChange={reloadAfterMutation} />
        </div>}
      </header>
      <div className={styles.body}>
        {selectionError && <p role="alert">{selectionError}</p>}
        {currentReviewVisible && loadError && <p role="alert">{loadError} <button className={styles.apply} type="button" onClick={() => { void refresh(); }}>Retry</button></p>}
        {currentReviewVisible && error && <p role="status">{message(error)}</p>}
        {currentReviewVisible && progress.pending > 0 && <p role="status">Checking files and transactions… {progress.pending} pending.</p>}
        {!currentReviewVisible ? <p role="status">{changingPeriod ? "Switching review period…" : "Select a valid period to view its files."}</p> : review ? <>
          {!hasRows && <section className={styles.empty}>
            <div className={styles.emptyIcon}><Upload size={25} aria-hidden="true" /></div>
            <h2>Upload your {monthLabel} {selectedYear} files</h2>
            <p>Start with a bank statement in CSV or PDF format. Add invoices, receipts or vouchers to check each transaction against its proof.</p>
            <button className={`${styles.button} ${styles.primary}`} type="button" disabled={changingPeriod}
              onClick={() => { setShowFiles(true); fileButton.current?.focus(); }}>
              <Upload size={16} aria-hidden="true" /> Upload files
            </button>
          </section>}
          {cleanedRevision === review.revision && <p role="status">{monthLabel} {selectedYear} data cleared.</p>}
          <ReviewTools key={cleanedRevision} snapshot={review} client={client} onRevisionChange={reloadAfterMutation}
            settled={progress.revision === review.revision && !progress.pending && !progress.provisional}
            onCleaned={(receipt) => {
              setShowFiles(false);
              setReview(undefined);
              setCleanedRevision(receipt.revision);
              reloadAfterMutation(receipt);
            }} />
        </> : !loadError && <p role="status">Loading review…</p>}
      </div>
    </section>
  );
}
