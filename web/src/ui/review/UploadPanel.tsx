"use client";

import { Banknote, Download as DownloadIcon, FileText } from "lucide-react";
import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../../components/ui/dialog";
import type {
  BatchRequest, CheckProgress, Download, FileKind, ProofReading, ProofType, ReviewError,
  ReviewFile, ReviewOperation, ReviewResult, UploadPanelProps, UploadRequest,
} from "../../review/contract";
import styles from "./UploadPanel.module.css";

const statementAccept = ".csv,.pdf,text/csv,application/pdf";
const proofAccept = ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png";
const money = new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR" });
const proofLabels: Record<ProofType, string> = {
  sales_invoice: "Sales invoice",
  delivery_order: "Delivery order",
  supplier_invoice: "Supplier invoice",
  receipt: "Receipt",
  bill: "Bill",
  payment_voucher: "Payment voucher",
  quotation: "Quotation",
  other: "Other",
};

type Failure = { message: string; retryable: boolean; code?: ReviewError["code"] | "SIGN_IN_REQUIRED" };
type TransferState = { label: "Waiting" | "Uploading" | "Stored" | "Submitted" } | { failure: Failure };
type Transfer = { input: UploadRequest; state: TransferState };
type Batch = { request: BatchRequest; transfers: Transfer[]; reserved: boolean; failure?: Failure };
type StatementOperation = { id: string; filename: string; result?: ReviewOperation };

function readSelectedFiles(event: ChangeEvent<HTMLInputElement>) {
  const files = Array.from(event.currentTarget.files ?? []);
  event.currentTarget.value = "";
  return files;
}

function failureMessage(error: ReviewError | { code: "SIGN_IN_REQUIRED" }): Failure {
  if (error.code === "SIGN_IN_REQUIRED") {
    return { message: "Sign in again to continue.", retryable: false, code: error.code };
  }
  const location = [error.row === undefined ? null : `Row ${error.row}`, error.field].filter(Boolean).join(", ");
  return {
    message: location ? `${location} — ${error.message}` : error.message,
    retryable: error.retry === true || error.code === "SERVICE_UNAVAILABLE",
    code: error.code,
  };
}

function cannotResolveStatement(code: Failure["code"]) {
  return code === "MONTH_LOCKED" || code === "NOT_FOUND" || code === "ACCESS_DENIED"
    || code === "SIGN_IN_REQUIRED" || code === "SELECTION_CHANGED";
}

async function request<T>(run: () => Promise<ReviewResult<T>>): Promise<{ data: T } | { failure: Failure }> {
  try {
    const result = await run();
    return result.ok ? { data: result.data } : { failure: failureMessage(result.error) };
  } catch {
    return { failure: { message: "Kino could not reach the workspace. Try again.", retryable: true } };
  }
}

function saveDownload({ body, filename }: Download) {
  const url = URL.createObjectURL(body);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function ReadingDetails({ reading }: { reading: ProofReading }) {
  const fields = [
    { label: "Document date", ...reading.date },
    { label: "Total", ...reading.totalSen, value: reading.totalSen.value === null ? null : money.format(reading.totalSen.value / 100) },
    { label: "Party", ...reading.party },
    { label: "Document number", ...reading.documentNumber },
  ];
  if (reading.type === "payment_voucher") {
    const { confidence, value } = reading.approvalSignature;
    fields.push({ label: "Approval signature", value: value === null ? null : value ? "Detected" : "Missing", confidence });
  }
  return (
    <dl className={styles.fields}>
      <div><dt>Document type</dt><dd>{proofLabels[reading.type]}</dd></div>
      {fields.map(({ label, value, confidence }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value ?? "Unknown"} <small>{Math.round(confidence * 100)}% confidence</small></dd>
        </div>
      ))}
    </dl>
  );
}

function CheckStatus({ checks }: { checks: CheckProgress }) {
  if (!checks.total && !checks.provisional) return null;
  const current = checks.currentFilenames.join(", ");
  return (
    <div className={styles.progress}>
      {checks.total > 0 && (
        <progress max={checks.total} value={checks.completed + checks.failed} aria-label="File checks" />
      )}
      <p role="status">
        {checks.total > 0 && `${checks.completed} of ${checks.total} checks complete.`}
        {checks.failed > 0 && ` ${checks.failed} failed.`}
        {checks.pending > 0 && ` ${checks.pending} pending.`}
        {current && ` Checking ${current}.`}
        {checks.provisional && " Review results are provisional while matching is pending."}
      </p>
    </div>
  );
}

function fileStatus(file: ReviewFile) {
  if (file.check === "failed") return "Check failed";
  if (file.check === "queued") return "Check queued";
  if (file.check === "running") return "Checking";
  if (file.reading?.readability === "unreadable") return "Needs attention";
  if (file.kind === "proof" && file.reading && !file.usableForMatching) {
    return "Set aside";
  }
  return file.kind === "statement" ? "Reconciled" : "Stored";
}

export function UploadPanel(props: UploadPanelProps) {
  const { companyId, period } = props.snapshot;
  return <ScopedUploadPanel key={JSON.stringify([companyId, period])} {...props} />;
}

function ScopedUploadPanel({ snapshot, commands, onRevisionChange }: UploadPanelProps) {
  const { companyId, period, files, statement, checks, allowedActions } = snapshot;
  const scope = { companyId, period };
  const panelId = useId();
  const statementInput = useRef<HTMLInputElement>(null);
  const panelHeading = useRef<HTMLHeadingElement>(null);
  const activeScope = useRef(false);
  const mutation = useRef(false);
  const commandKeys = useRef(new Map<string, string>());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [batch, setBatch] = useState<Batch | null>(null);
  const [operation, setOperation] = useState<StatementOperation | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);
  const [pollAttempt, setPollAttempt] = useState(0);
  const [confirmationNeedsRefresh, setConfirmationNeedsRefresh] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);

  useEffect(() => {
    activeScope.current = true;
    return () => { activeScope.current = false; };
  }, []);

  const operationId = operation?.id;
  const stage = operation?.result?.stage;
  const waiting = !!operationId && (!stage || stage === "staged" || stage === "validating");
  const readOperation = commands.readOperation;
  useEffect(() => {
    if (!operationId || !waiting) return;
    const controller = new AbortController();
    let timer: number | undefined;
    async function refresh(id: string) {
      const result = await request(() => readOperation({ scope: { companyId, period }, operationId: id, signal: controller.signal }));
      if (controller.signal.aborted) return;
      if ("failure" in result) {
        setPollError(result.failure.message);
        return;
      }
      const receipt = result.data;
      setPollError(null);
      setOperation((current) => current?.id === id ? { ...current, result: receipt } : current);
      if (receipt.stage === "staged" || receipt.stage === "validating") {
        timer = window.setTimeout(() => void refresh(id), 800);
      } else {
        onRevisionChange(receipt);
      }
    }
    void refresh(operationId);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [companyId, period, operationId, waiting, pollAttempt, readOperation, onRevisionChange]);

  async function mutate(run: () => Promise<void>) {
    if (mutation.current || !allowedActions.upload) return;
    mutation.current = true;
    setBusy(true);
    setError(null);
    try {
      await run();
    } finally {
      mutation.current = false;
      if (activeScope.current) setBusy(false);
    }
  }

  function commandKey(action: string) {
    const existing = commandKeys.current.get(action);
    if (existing) return existing;
    const key = crypto.randomUUID();
    commandKeys.current.set(action, key);
    return key;
  }

  function transferBatch(next: Batch, transfers: Transfer[]) {
    return mutate(async () => {
      const show = () => setBatch({ ...next, transfers: [...next.transfers] });
      next = { ...next, transfers: [...next.transfers], failure: undefined };
      show();
      if (!next.reserved) {
        const result = await request(() => commands.reserveBatch({
          scope, input: next.request, idempotencyKey: next.request.batchId,
        }));
        if (!activeScope.current) return;
        if ("failure" in result) {
          next.failure = result.failure;
          show();
          return;
        }
        next.reserved = true;
      }

      for (const { input } of transfers) {
        const index = next.transfers.findIndex((transfer) => transfer.input.itemId === input.itemId);
        next.transfers[index] = { input, state: { label: "Uploading" } };
        show();
        const result = await request(() => commands.upload({ scope, input, idempotencyKey: input.itemId }));
        if (!activeScope.current) return;
        let state: TransferState;
        if ("failure" in result) {
          state = { failure: result.failure };
        } else if ("revision" in result.data) {
          state = { label: "Stored" };
          onRevisionChange(result.data);
        } else {
          state = { label: "Submitted" };
          setPollError(null);
          setConfirmationNeedsRefresh(false);
          setOperation({ id: result.data.operationId, filename: input.file.name });
          onRevisionChange({ revision: snapshot.revision });
        }
        next.transfers[index] = { input, state };
        show();
      }
    });
  }

  function beginUpload(kind: FileKind, selected: File[], replace?: ReviewFile) {
    if (!selected.length) return;
    const batchId = crypto.randomUUID();
    const transfers: Transfer[] = selected.map((file) => {
      const item = { kind, batchId, itemId: crypto.randomUUID(), file };
      const input = replace
        ? { ...item, replaceSlotId: replace.slotId, expectedFileVersionId: replace.fileVersionId }
        : item;
      return { input, state: { label: "Waiting" } };
    });
    return transferBatch({
      request: {
        batchId,
        items: transfers.map(({ input }) => ({
          itemId: input.itemId, kind, filename: input.file.name,
          ...(replace ? { replaceSlotId: replace.slotId } : {}),
        })),
      },
      transfers,
      reserved: false,
    }, transfers);
  }

  async function refreshConfirmation(pending: StatementOperation) {
    const result = await request(() => readOperation({ scope, operationId: pending.id }));
    if (!activeScope.current) return;
    if ("failure" in result) {
      setError(result.failure.message);
      if (cannotResolveStatement(result.failure.code)) setOperation(null);
      return;
    }
    setConfirmationNeedsRefresh(false);
    setOperation({ ...pending, result: result.data });
    onRevisionChange(result.data);
    if (result.data.stage === "awaiting_confirmation") {
      setError("The review changed. Review the replacement and confirm again.");
    }
  }

  function resolveStatement(action: "confirm" | "cancel") {
    const current = operation?.result;
    if (!current || current.stage !== "awaiting_confirmation") return;
    if (confirmationNeedsRefresh && action === "cancel") {
      setOperation(null);
      setError("The replacement is still awaiting confirmation.");
      return;
    }
    return mutate(async () => {
      if (confirmationNeedsRefresh) {
        await refreshConfirmation(operation);
        return;
      }
      const expectedRevision = current.revision;
      const command = action === "confirm" ? commands.confirmOperation : commands.cancelOperation;
      const actionKey = JSON.stringify([action, current.operationId, expectedRevision]);
      const result = await request(() => command({
        scope, operationId: current.operationId,
        input: { expectedRevision }, idempotencyKey: commandKey(actionKey),
      }));
      if (!activeScope.current) return;
      if ("failure" in result) {
        const { code, message } = result.failure;
        if (code === "STALE_REVISION") {
          commandKeys.current.delete(actionKey);
          setConfirmationNeedsRefresh(true);
          await refreshConfirmation(operation);
        } else {
          setError(message);
          if (cannotResolveStatement(code)) setOperation(null);
        }
        return;
      }
      commandKeys.current.delete(actionKey);
      setOperation({ ...operation, id: current.operationId, filename: operation.filename, result: result.data });
      onRevisionChange(result.data);
    });
  }

  function retryCheck(fileVersionId: string) {
    return mutate(async () => {
      const actionKey = `retry:${fileVersionId}`;
      const result = await request(() => commands.retryFile({
        scope, input: undefined, fileVersionId, idempotencyKey: commandKey(actionKey),
      }));
      if (!activeScope.current) return;
      if ("failure" in result) {
        setError(result.failure.message);
      } else {
        commandKeys.current.delete(actionKey);
        onRevisionChange(result.data);
      }
    });
  }

  async function download(key: string, run: () => Promise<ReviewResult<Download>>) {
    setDownloading(key);
    setError(null);
    const result = await request(run);
    if (!activeScope.current) return;
    setDownloading(null);
    if ("failure" in result) {
      setError(result.failure.message);
    } else {
      saveDownload(result.data);
    }
  }

  const historicalIds = new Set(files.flatMap(({ previousVersionIds }) => previousVersionIds));
  const available = files.filter((file) => file.storage === "available" && !historicalIds.has(file.fileVersionId));
  const proofCount = available.filter(({ kind }) => kind === "proof").length;
  const retryable = batch?.transfers.filter(({ state }) => "failure" in state && state.failure.retryable) ?? [];
  const hasFailure = !!batch?.failure || batch?.transfers.some(({ state }) => "failure" in state);
  const canChoose = allowedActions.upload && !busy && !hasFailure;
  const confirming = allowedActions.upload && stage === "awaiting_confirmation";
  const currentUpload = batch?.transfers.findIndex(({ state }) => "label" in state && state.label === "Uploading") ?? -1;
  const transferred = batch?.transfers.filter(({ state }) =>
    "failure" in state || state.label === "Stored" || state.label === "Submitted").length ?? 0;

  return (
    <section className={styles.panel} aria-labelledby={panelId}>
      <h2 id={panelId} ref={panelHeading} tabIndex={-1}>{allowedActions.upload ? "Upload files" : "Stored files"} · {new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(period + "-01T00:00:00Z"))}</h2>
      {allowedActions.upload && (
        <p className={styles.notice}>This is a demo workspace. Upload synthetic statements and proof only.</p>
      )}
      <div className={styles.intake}>
        <div className={styles.card}>
          <h3><Banknote size={18} aria-hidden="true" />Bank statement</h3>
          {allowedActions.upload && (
            <>
              <p>Choose one CIMB CSV or selectable-text PDF. Use the CSV template for scanned statements or other layouts.</p>
              <label className={styles.picker}>
                {statement ? "Choose replacement statement" : "Choose statement"}
                <input ref={statementInput} type="file" accept={statementAccept}
                  disabled={!canChoose || waiting || confirming}
                  onChange={(event) => void beginUpload("statement", readSelectedFiles(event))} />
              </label>
              <button type="button" className={styles.button} disabled={!!downloading}
                onClick={() => void download("template", () => commands.statementTemplate({ scope }))}>
                <DownloadIcon size={16} aria-hidden="true" /> Download CSV template
              </button>
            </>
          )}
          {statement && (
            <p className={styles.reconciliation}>
              Reconciled <strong>{statement.filename}</strong><br />
              Opening {money.format(statement.openingBalanceSen / 100)} · Closing {money.format(statement.closingBalanceSen / 100)}
            </p>
          )}
        </div>
        <div className={styles.card}>
          <h3><FileText size={18} aria-hidden="true" />Supporting files / proof</h3>
          <p>{proofCount} of 60 supporting files stored.</p>
          {allowedActions.upload && (
            <>
              <p>Choose PDF, JPG, JPEG or PNG files in one batch.</p>
              <label className={styles.picker}>
                Choose supporting files
                <input type="file" accept={proofAccept} multiple disabled={!canChoose}
                  onChange={(event) => void beginUpload("proof", readSelectedFiles(event))} />
              </label>
            </>
          )}
        </div>
      </div>

      {batch && (
        <div className={styles.progress}>
          <progress max={batch.transfers.length} value={transferred} aria-label="File transfers" />
          <p role="status">
            {currentUpload >= 0
              ? `Uploading ${currentUpload + 1} of ${batch.transfers.length}: ${batch.transfers[currentUpload].input.file.name}`
              : `${transferred} of ${batch.transfers.length} file transfers processed.`}
          </p>
          {batch.failure && <p className={styles.error} role="alert">{batch.failure.message}</p>}
          <ul className={styles.results}>
            {batch.transfers.map(({ input, state }) => (
              <li key={input.itemId}>
                <strong>{input.file.name}</strong>
                <span>{"failure" in state ? `Upload failed. ${state.failure.message}` : state.label}</span>
              </li>
            ))}
          </ul>
          {hasFailure && allowedActions.upload && (
            <div className={styles.actions}>
              {(batch.failure?.retryable || retryable.length > 0) && (
                <button type="button" className={styles.button} disabled={busy}
                  onClick={() => void transferBatch(batch, batch.failure ? batch.transfers : retryable)}>
                  Retry failed uploads
                </button>
              )}
              <button type="button" className={styles.button} disabled={busy} onClick={() => {
                setBatch(null);
                panelHeading.current?.focus();
              }}>Dismiss upload results</button>
            </div>
          )}
        </div>
      )}

      {waiting && <p className={styles.progress} role="status">Checking statement {operation?.filename}…</p>}
      {pollError && (
        <div className={styles.progress}>
          <p className={styles.error} role="alert">{pollError}</p>
          <button type="button" className={styles.button} onClick={() => {
            setPollError(null);
            setPollAttempt((attempt) => attempt + 1);
          }}>Refresh statement status</button>
        </div>
      )}
      {stage === "failed" && (
        <p className={styles.error} role="alert">
          {operation?.result?.error ? failureMessage(operation.result.error).message : "The statement could not be checked."}
          {" Choose a corrected statement to try again."}
        </p>
      )}
      {stage === "cancelled" && <p role="status">Statement replacement cancelled.</p>}
      <CheckStatus checks={checks} />
      {error && !confirming && <p className={styles.error} role="alert">{error}</p>}

      {available.length > 0 && (
        <div className={styles.files}>
          <h3>Stored files</h3>
          {available.map((file) => (
            <details className={styles.file} key={file.slotId}>
              <summary><strong>{file.filename}</strong><span>{fileStatus(file)}</span></summary>
              <div className={styles.details}>
                {file.reason && <p>{file.reason}</p>}
                {file.reading && <ReadingDetails reading={file.reading} />}
                <div className={styles.actions}>
                  <button type="button" className={styles.button} disabled={!!downloading}
                    onClick={() => void download(file.fileVersionId, () => commands.readOriginal({ scope, fileVersionId: file.fileVersionId }))}>
                    <DownloadIcon size={16} aria-hidden="true" /> Download current original
                  </button>
                  {allowedActions.upload && file.check === "failed" && file.kind === "proof" && (
                    <button type="button" className={styles.button} disabled={busy}
                      onClick={() => void retryCheck(file.fileVersionId)}>Retry check</button>
                  )}
                </div>
                {allowedActions.upload && file.kind === "proof" && (
                  <label className={styles.picker}>
                    Replace {file.filename}
                    <input type="file" accept={proofAccept} disabled={!canChoose}
                      onChange={(event) => void beginUpload("proof", readSelectedFiles(event), file)} />
                  </label>
                )}
                {file.previousVersionIds.length > 0 && (
                  <div>
                    <h4>Previous originals</h4>
                    <ul className={styles.history}>
                      {file.previousVersionIds.map((fileVersionId, index) => {
                        const previous = files.find((candidate) => candidate.fileVersionId === fileVersionId);
                        return (
                          <li key={fileVersionId}>
                            <button type="button" className={styles.button} disabled={!!downloading}
                              onClick={() => void download(fileVersionId, () => commands.readOriginal({ scope, fileVersionId }))}>
                              <DownloadIcon size={16} aria-hidden="true" />
                              {previous ? `Download ${previous.filename}` : `Download previous original ${index + 1}`}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>
            </details>
          ))}
        </div>
      )}

      <Dialog open={confirming}>
        <DialogContent showCloseButton={false} className={styles.confirmation}
          onEscapeKeyDown={(event) => { event.preventDefault(); if (!busy) void resolveStatement("cancel"); }}
          onInteractOutside={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            window.setTimeout(() => {
              if (statementInput.current && !statementInput.current.disabled) statementInput.current.focus();
              else panelHeading.current?.focus();
            }, 0);
          }}>
          <DialogTitle>Replace the current statement?</DialogTitle>
          <DialogDescription>
            Applying {operation?.filename} replaces the bank lines, clears their review decisions, draft and responses, and checks the retained proof again.
          </DialogDescription>
          {error && <p className={styles.error} role="alert">{error}</p>}
          <div className={styles.actions}>
            <button type="button" className={styles.button} disabled={busy}
              onClick={() => void resolveStatement("cancel")}>{confirmationNeedsRefresh ? "Close" : "Cancel"}</button>
            <button type="button" className={`${styles.button} ${styles.primary}`} disabled={busy}
              onClick={() => void resolveStatement("confirm")}>
              {confirmationNeedsRefresh ? "Refresh confirmation" : "Replace statement"}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
