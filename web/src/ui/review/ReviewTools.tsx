"use client";

import { useEffect, useRef, useState } from "react";
import type { ReviewClient, ReviewErrorResponse, ReviewLineDetail, ReviewSnapshot, RevisionReceipt } from "../../review/contract";
import { DecisionEditor } from "./DecisionEditor";
import { AssumptionsList } from "./AssumptionsList";
import { ReviewQueue } from "./ReviewQueue";
import { LineReview } from "./LineReview";

export type ReviewToolsProps = {
  snapshot: ReviewSnapshot;
  client: ReviewClient;
  onRevisionChange: (receipt: RevisionReceipt) => void;
};

export function errorMessage(error: ReviewErrorResponse["error"]) {
  return error.code === "SIGN_IN_REQUIRED" ? "Sign in again to continue." : error.message;
}

export function ReviewTools({ snapshot, client, onRevisionChange }: ReviewToolsProps) {
  const [detail, setDetail] = useState<ReviewLineDetail | null>(null);
  const [error, setError] = useState("");
  const [loadingSample, setLoadingSample] = useState(false);
  const [loadingLine, setLoadingLine] = useState(false);
  const lineRead = useRef<AbortController | null>(null);
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; lineRead.current?.abort(); };
  }, []);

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

  return <>
    {snapshot.allowedActions.loadSample && <div><button className="rounded-md border bg-white px-4 py-2 font-semibold text-emerald-900 disabled:opacity-50"
      type="button" disabled={loadingSample} onClick={() => void loadSample()}>{loadingSample ? "Loading sample…" : "Try sample month"}</button></div>}
    {error && <p role="alert">{error}</p>}
    {loadingLine && <p role="status">Opening transaction…</p>}
    {snapshot.rows.length > 0 && <ReviewQueue rows={snapshot.rows} summary={snapshot.summary} onReview={id => void openLine(id)} />}
    <AssumptionsList rows={snapshot.rows} />
    {detail && <LineReview scope={snapshot} detail={detail} readOriginal={client.readOriginal} onClose={() => setDetail(null)}>
      <DecisionEditor scope={snapshot} detail={detail} commands={client} canEdit={snapshot.allowedActions.editLines}
        onChange={receipt => { setDetail(receipt.line); onRevisionChange(receipt); }} />
    </LineReview>}
  </>;
}
