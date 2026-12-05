"use client";

import { Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ReviewDraft } from "../../review/contract";
import type { ReviewToolsProps } from "./ReviewTools";
import { errorMessage } from "./client";
import styles from "./RequestAction.module.css";
import { RequestDrawer } from "./RequestDrawer";

export function RequestAction({ snapshot, client, onRevisionChange }: ReviewToolsProps) {
  const [draft, setDraft] = useState<ReviewDraft | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const read = useRef<AbortController | null>(null);
  useEffect(() => () => read.current?.abort(), []);
  async function open() {
    setError("");
    setBusy(true);
    const controller = new AbortController();
    read.current = controller;
    try {
      const result = await client.readDraft({ scope: snapshot, signal: controller.signal });
      if (controller.signal.aborted) return;
      if (result.ok) setDraft(result.data);
      else setError(errorMessage(result.error));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return <div className={styles.actions}>
    <span className={styles.status}>Not sent</span>
    <button ref={trigger} type="button" disabled={busy || (!snapshot.draftAvailable && (!snapshot.allowedActions.editDraft || !snapshot.summary.needsAttention))}
      className={styles.request}
      onClick={() => void open()}>
      <Sparkles size={16} color="#a044aa" aria-hidden="true" />
      {busy ? "Opening request…" : snapshot.draftAvailable ? "View client request" : "Draft client request"}
    </button>
    {error && <p role="alert">{error}</p>}
    {draft && <RequestDrawer scope={snapshot} draft={draft} openRows={snapshot.rows.filter(row => row.reviewCategory !== null)}
      commands={client} readOnly={!snapshot.allowedActions.editDraft} onRevisionChange={onRevisionChange}
      onClose={() => { setDraft(null); requestAnimationFrame(() => trigger.current?.focus()); }} />}
  </div>;
}
