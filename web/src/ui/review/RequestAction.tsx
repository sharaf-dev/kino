"use client";

import { Sparkles } from "lucide-react";
import type { AssistantDraftItem } from "../../review/assistant";
import type { DraftItem, ReviewDraft, ReviewRow, ReviewSnapshot } from "../../review/contract";
import styles from "./RequestAction.module.css";

export type AssistantDraftSelection = { items: AssistantDraftItem[]; explicitIds: ReadonlySet<string> };

export function seedAssistantDraft(draft: ReviewDraft, rows: ReviewRow[], selection: AssistantDraftSelection): ReviewDraft {
  const isNew = draft.version === 0 && draft.items.length === 0;
  const existing = new Set(draft.items.map(({ lineId }) => lineId));
  const suggestions = new Map(selection.items.filter(({ id }) => isNew || selection.explicitIds.has(id))
    .map(({ id, text }) => [id, text]));
  const items = rows.flatMap((row): DraftItem[] => {
    const question = suggestions.get(row.id)?.trim();
    if (!question || existing.has(row.id) || row.reviewCategory === null) return [];
    return [{
      lineId: row.id, question, date: row.date, amountSen: row.amountSen, party: row.description,
      reviewCategory: row.reviewCategory, state: "open",
    }];
  });
  return items.length ? { ...draft, items: [...draft.items, ...items] } : draft;
}

export function RequestAction({ snapshot, busy, onOpen }: {
  snapshot: ReviewSnapshot; busy: boolean; onOpen: () => void;
}) {
  return <div className={styles.actions}>
    <span className={styles.status}>Not sent</span>
    <button type="button" disabled={busy || (!snapshot.draftAvailable && (!snapshot.allowedActions.editDraft || !snapshot.summary.needsAttention))}
      className={styles.request} onClick={onOpen}>
      <Sparkles size={16} color="#a044aa" aria-hidden="true" />
      {busy ? "Opening request…" : snapshot.draftAvailable ? "View client request" : "Draft client request"}
    </button>
  </div>;
}
