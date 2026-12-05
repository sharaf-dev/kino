"use client";

import { Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ReviewDraft } from "../../review/contract";
import { errorMessage, type ReviewToolsProps } from "./ReviewTools";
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
  return <div>
    <button ref={trigger} type="button" disabled={busy || (!snapshot.draftAvailable && (!snapshot.allowedActions.editDraft || !snapshot.summary.needsAttention))}
      className="inline-flex items-center gap-2 rounded-md border border-emerald-200 bg-white px-4 py-2 font-semibold text-emerald-950 disabled:opacity-50"
      onClick={() => void open()}>
      <Sparkles size={18} color="#a044aa" aria-hidden="true" />
      {busy ? "Opening request…" : snapshot.draftAvailable ? "View client request" : "Draft client request"}
    </button>
    {error && <p role="alert">{error}</p>}
    {draft && <RequestDrawer scope={snapshot} draft={draft} openRows={snapshot.rows.filter(row => row.reviewCategory !== null)}
      commands={client} readOnly={!snapshot.allowedActions.editDraft} onRevisionChange={onRevisionChange}
      onClose={() => { setDraft(null); requestAnimationFrame(() => trigger.current?.focus()); }} />}
  </div>;
}
