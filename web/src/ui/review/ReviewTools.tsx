"use client";

import { useEffect, useRef, useState } from "react";
import type { ReviewClient, ReviewDraft, ReviewLineDetail, ReviewSnapshot, RevisionReceipt } from "../../review/contract";
import { errorMessage } from "./client";
export { errorMessage } from "./client";
import { DecisionEditor } from "./DecisionEditor";
import { AssumptionsList } from "./AssumptionsList";
import { RequestAction, seedAssistantDraft, type AssistantDraftSelection } from "./RequestAction";
import { RequestDrawer } from "./RequestDrawer";
import { ReviewAssistant } from "./ReviewAssistant";
import { ReviewQueue } from "./ReviewQueue";
import { LineReview } from "./LineReview";

export type ReviewToolsProps = {
  snapshot: ReviewSnapshot;
  client: ReviewClient;
  onRevisionChange: (receipt: RevisionReceipt) => void;
};

export function ReviewTools({ snapshot, client, onRevisionChange, settled, onCleaned }: ReviewToolsProps & {
  settled: boolean;
  onCleaned: (receipt: RevisionReceipt) => void;
}) {
  const periodLabel = new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(snapshot.period + "-01T00:00:00Z"));
  const statement = snapshot.statement;
  const reconciled = statement && statement.openingBalanceSen + snapshot.rows.reduce((net, row) =>
    net + row.moneyInSen - row.moneyOutSen, 0) === statement.closingBalanceSen;
  const [detail, setDetail] = useState<ReviewLineDetail | null>(null);
  const [draft, setDraft] = useState<{ value: ReviewDraft; assistantLineIds?: string[] } | null>(null);
  const [openingDraft, setOpeningDraft] = useState(false);
  const [error, setError] = useState("");
  const [loadingSample, setLoadingSample] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [cleanError, setCleanError] = useState("");
  const cleanRequest = useRef<{ revision: number; key: string } | null>(null);
  const [loadingLine, setLoadingLine] = useState(false);
  const lineRead = useRef<AbortController | null>(null);
  const draftRead = useRef<AbortController | null>(null);
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; lineRead.current?.abort(); draftRead.current?.abort(); };
  }, []);
  useEffect(() => () => draftRead.current?.abort(), [snapshot.revision]);

  const inspectedId = detail?.row.id;
  const inspectedRevision = detail?.revision;
  useEffect(() => {
    if (!inspectedId || inspectedRevision === undefined || inspectedRevision >= snapshot.revision) return;
    const controller = new AbortController();
    void client.readLine({ scope: { companyId: snapshot.companyId, period: snapshot.period }, lineId: inspectedId, signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      if (result.ok) setDetail(result.data);
      else { setError(errorMessage(result.error)); setDetail(null); }
    });
    return () => controller.abort();
  }, [client, snapshot.companyId, snapshot.period, snapshot.revision, inspectedId, inspectedRevision]);

  async function openLine(lineId: string) {
    lineRead.current?.abort();
    const controller = new AbortController();
    lineRead.current = controller;
    setLoadingLine(true);
    setError("");
    try {
      const result = await client.readLine({ scope: snapshot, lineId, signal: controller.signal });
      if (controller.signal.aborted) return;
      if (result.ok) setDetail(result.data);
      else setError(errorMessage(result.error));
    } finally {
      if (!controller.signal.aborted) setLoadingLine(false);
    }
  }

  async function loadSample() {
    const occupied = snapshot.files.length > 0 || snapshot.rows.length > 0 || snapshot.checks.pending > 0 || snapshot.draftAvailable;
    if (occupied && !window.confirm("Replace this company’s November review with the preprocessed sample? The current transactions, decisions and draft will be replaced.")) return;
    setCleanError("");
    setLoadingSample(true);
    setError("");
    try {
      const result = await client.loadSample({ scope: snapshot, idempotencyKey: crypto.randomUUID(),
        input: { expectedRevision: snapshot.revision, replaceConfirmed: occupied } });
      if (!alive.current) return;
      if (!result.ok) setError(errorMessage(result.error));
      onRevisionChange(result.ok && "revision" in result.data ? result.data : { revision: snapshot.revision });
    } finally {
      if (alive.current) setLoadingSample(false);
    }
  }

  async function openDraft(proposal?: AssistantDraftSelection) {
    if (draftRead.current || draft || (proposal && !snapshot.allowedActions.editDraft)) return;
    const controller = new AbortController();
    draftRead.current = controller;
    setOpeningDraft(true);
    setError("");
    try {
      const result = await client.readDraft({ scope: snapshot, signal: controller.signal });
      if (controller.signal.aborted) return;
      if (!result.ok) {
        setError(errorMessage(result.error));
        return;
      }
      if (result.data.revision !== snapshot.revision) {
        onRevisionChange(result.data);
        setError("The review changed. Open the client request again.");
        return;
      }
      const value = proposal ? seedAssistantDraft(result.data, snapshot.rows, proposal) : result.data;
      const saved = new Set(result.data.items.map(({ lineId }) => lineId));
      setDraft({ value, assistantLineIds: value.items.filter(({ lineId }) => !saved.has(lineId)).map(({ lineId }) => lineId) });
    } catch {
      if (!controller.signal.aborted) setError("Kino could not open the client request. Try again.");
    } finally {
      draftRead.current = null;
      if (alive.current) setOpeningDraft(false);
    }
  }

  async function cleanMonth() {
    if (!window.confirm(`Permanently clear ${periodLabel} for ${snapshot.company.name}? This deletes the statement, supporting files, transactions, decisions, client request and Kino chat history for this month.`)) return;
    setCleaning(true);
    setCleanError("");
    if (cleanRequest.current?.revision !== snapshot.revision) {
      cleanRequest.current = { revision: snapshot.revision, key: crypto.randomUUID() };
    }
    try {
      const result = await client.cleanMonth({ scope: snapshot, input: { expectedRevision: snapshot.revision, confirmed: true },
        idempotencyKey: cleanRequest.current.key });
      if (!alive.current) return;
      if (result.ok) onCleaned(result.data);
      else {
        setCleanError(errorMessage(result.error));
        if (result.error.code === "STALE_REVISION" || result.error.code === "MONTH_LOCKED") {
          onRevisionChange({ revision: snapshot.revision });
        }
      }
    } finally {
      if (alive.current) setCleaning(false);
    }
  }

  return <>
    {error && <p role="alert">{error}</p>}
    {loadingLine && <p role="status">Opening transaction…</p>}
    {snapshot.rows.length > 0 && <ReviewQueue rows={snapshot.rows} summary={snapshot.summary} onReview={id => void openLine(id)}
      subtitle={`CIMB statement · ${periodLabel}${reconciled ? " · Balance reconciled" : ""}`}
      toolbar={<RequestAction snapshot={snapshot} busy={openingDraft} onOpen={() => void openDraft()} />} />}
    <AssumptionsList rows={snapshot.rows} />
    {snapshot.allowedActions.upload && <div className="flex flex-wrap items-center gap-2">
      {snapshot.allowedActions.loadSample && <button className="rounded-md border bg-white px-4 py-2 font-semibold text-emerald-900 disabled:opacity-50"
      type="button" disabled={loadingSample || cleaning} onClick={() => void loadSample()}>{loadingSample ? "Loading sample…" : "Try sample month"}</button>}
      <button className="rounded-md border bg-white px-4 py-2 font-semibold text-red-800 disabled:opacity-50"
        type="button" disabled={loadingSample || cleaning || snapshot.revision === 0} onClick={() => void cleanMonth()}>
        {cleaning ? "Cleaning…" : "Clean data"}
      </button>
      {cleanError && <p role="alert">{cleanError}</p>}
    </div>}
    {detail && <LineReview scope={snapshot} detail={detail} readOriginal={client.readOriginal} onClose={() => setDetail(null)}>
      <DecisionEditor scope={snapshot} detail={detail} commands={client} canEdit={snapshot.allowedActions.editLines}
        onChange={receipt => { setDetail(receipt.line); onRevisionChange(receipt); }} />
    </LineReview>}
    {draft && <RequestDrawer scope={snapshot} draft={draft.value} assistantLineIds={draft.assistantLineIds}
      openRows={snapshot.rows.filter((row) => row.reviewCategory !== null)}
      commands={client} readOnly={!snapshot.allowedActions.editDraft} onRevisionChange={onRevisionChange}
      onClose={() => setDraft(null)} />}
    <ReviewAssistant snapshot={snapshot} settled={settled} draftBusy={openingDraft || !!draft}
      onLine={(id) => void openLine(id)} onDraft={(items) => void openDraft(items)}
      onRefresh={() => onRevisionChange({ revision: snapshot.revision })} />
  </>;
}
