"use client";

import { Mail, Plus, Save, Trash2 } from "lucide-react";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "../../../components/ui/sheet";
import type { DraftEmailPreview, DraftItem, DraftItemInput, RequestDrawerProps, ReviewError } from "../../review/contract";
import {
  draftQuestionIssue, requestCategories, requestCategoryOrder, requestTransaction,
} from "../../review/request-text";
import styles from "./RequestDrawer.module.css";

type Action = "suggest" | "save" | "email";
type Feedback = { message: string; lineId?: string };

function feedback(error: ReviewError | { code: "SIGN_IN_REQUIRED" }): Feedback {
  return error.code === "SIGN_IN_REQUIRED" ? { message: "Sign in again to continue." }
    : { message: error.message, lineId: error.lineId };
}

export function draftEmailLink({ to, subject, body }: Pick<DraftEmailPreview, "to" | "subject" | "body">): string {
  const recipient = encodeURIComponent(to).replaceAll("%40", "@");
  const message = body.replace(/\r\n?|\n/g, "\r\n");
  return `mailto:${recipient}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`;
}

export function RequestDrawer(props: RequestDrawerProps) {
  return <ScopedRequestDrawer key={JSON.stringify([props.scope.companyId, props.scope.period])} {...props} />;
}

function ScopedRequestDrawer({
  scope, draft, assistantLineIds, openRows, commands, onRevisionChange, onClose, readOnly = false,
}: RequestDrawerProps) {
  const [items, setItems] = useState(draft.items);
  const [base, setBase] = useState({ revision: draft.revision, version: draft.version });
  const [action, setAction] = useState<Action | null>(null);
  const [problem, setProblem] = useState<Feedback | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const pendingAssistant = useRef(new Set(assistantLineIds ?? []));
  const titleId = useId();
  const active = useRef(false);
  const started = useRef(false);
  const inflight = useRef(false);
  const returnFocus = useRef<HTMLElement | null>(null);
  const inputs = useRef(new Map<string, HTMLTextAreaElement>());
  const addButton = useRef<HTMLButtonElement>(null);
  const saveKey = useRef<{ payload: string; key: string } | null>(null);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const rows = new Map(openRows.filter((row) => row.reviewCategory !== null).map((row) => [row.id, row]));
  const visible = (readOnly ? draft.items : items).map((item): DraftItem => {
    const category = rows.get(item.lineId)?.reviewCategory ?? null;
    return category ? { ...item, state: "open", reviewCategory: category } : { ...item, state: "already_resolved" };
  });
  const selected = new Set(visible.map(({ lineId }) => lineId));
  const addable = [...rows.values()].filter(({ id }) => !selected.has(id));
  const outstanding = visible.filter(({ state }) => state === "open").length;

  async function perform(nextAction: Action, work: () => Promise<void>) {
    if (inflight.current || readOnly) return;
    inflight.current = true;
    setAction(nextAction);
    setProblem(null);
    setNotice(null);
    try {
      await work();
    } catch {
      if (active.current) setProblem({ message: "Kino could not reach the workspace. Try again." });
    } finally {
      inflight.current = false;
      if (active.current) setAction(null);
    }
  }

  function addOutstanding(ids: string[]) {
    if (!ids.length) return;
    return perform("suggest", async () => {
      const result = await commands.suggestDraft({ scope, input: { lineIds: ids } });
      if (!active.current) return;
      if (!result.ok) {
        setProblem(feedback(result.error));
      } else {
        setItems((current) => {
          const included = new Set(current.map(({ lineId }) => lineId));
          return [...current, ...result.data.items.filter(({ lineId }) => !included.has(lineId))];
        });
      }
    });
  }

  const suggestInitially = useEffectEvent(() => {
    if (readOnly || started.current || draft.version !== 0 || items.length || !addable.length) return;
    started.current = true;
    void addOutstanding(addable.map(({ id }) => id));
  });

  useEffect(() => {
    suggestInitially();
  }, [readOnly, draft.version, openRows]);

  useEffect(() => {
    if (problem?.lineId && !action) inputs.current.get(problem.lineId)?.focus();
  }, [problem, action]);

  function validate(): DraftItemInput[] | null {
    for (const { lineId, question } of visible) {
      const issue = draftQuestionIssue(question);
      if (issue) {
        setProblem({ lineId, message: issue });
        return null;
      }
    }
    return visible.map(({ lineId, question }) => ({ lineId, question }));
  }

  async function save() {
    const updated = validate();
    if (!updated) return;
    await perform("save", async () => {
      const expectedRevision = draft.version === base.version ? Math.max(base.revision, draft.revision) : base.revision;
      const selectedFromAssistant = updated.filter(({ lineId }) => pendingAssistant.current.has(lineId)).map(({ lineId }) => lineId);
      const input = { expectedRevision, items: updated, ...(selectedFromAssistant.length && { assistantLineIds: selectedFromAssistant }) };
      const payload = JSON.stringify(input);
      if (saveKey.current?.payload !== payload) saveKey.current = { payload, key: crypto.randomUUID() };
      const result = await commands.saveDraft({ scope, input, idempotencyKey: saveKey.current.key });
      if (!active.current) return;
      if (!result.ok) {
        setProblem(feedback(result.error));
      } else {
        saveKey.current = null;
        pendingAssistant.current.clear();
        setItems(result.data.items);
        setBase({ revision: result.data.revision, version: result.data.version });
        onRevisionChange(result.data);
        setNotice(result.data.activity ? `Draft saved. ${result.data.activity}` : "Draft saved.");
      }
    });
  }

  async function email() {
    const updated = validate();
    if (!updated) return;
    await perform("email", async () => {
      const result = await commands.previewDraftEmail({ scope, input: { items: updated } });
      if (!active.current) return;
      if (!result.ok) {
        setProblem(feedback(result.error));
        return;
      }
      if (!result.data.outstandingCount) {
        setNotice("There are no outstanding questions for email.");
        return;
      }
      const link = document.createElement("a");
      link.href = draftEmailLink(result.data);
      document.body.appendChild(link);
      link.click();
      link.remove();
      setNotice("Email prepared. Draft status is Not sent.");
    });
  }

  function update(lineId: string, question: string) {
    setItems((current) => current.map((item) => item.lineId === lineId ? { ...item, question } : item));
    setProblem((current) => current?.lineId === lineId ? null : current);
    setNotice(null);
  }

  function remove(lineId: string) {
    const remaining = items.filter((item) => item.lineId !== lineId);
    const next = remaining[items.findIndex((item) => item.lineId === lineId)] ?? remaining.at(-1);
    setItems(remaining);
    setProblem((current) => current?.lineId === lineId ? null : current);
    setNotice(null);
    window.setTimeout(() => {
      const focus = next && inputs.current.get(next.lineId);
      if (focus && !focus.readOnly) focus.focus();
      else addButton.current?.focus();
    }, 0);
  }

  const busy = action !== null;
  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent className={styles.drawer}
        onOpenAutoFocus={() => {
          if (document.activeElement instanceof HTMLElement) returnFocus.current = document.activeElement;
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          window.setTimeout(() => returnFocus.current?.focus(), 0);
        }}>
        <header className={styles.header}>
          <SheetTitle>Client request</SheetTitle>
          <SheetDescription>Review the questions for this company and month.</SheetDescription>
          <p className={styles.delivery}>Not sent</p>
        </header>

        <div className={styles.groups}>
          {requestCategoryOrder.map((category) => {
            const group = visible.filter((item) => item.reviewCategory === category);
            if (!group.length) return null;
            return (
              <section key={category} className={styles.group} aria-labelledby={`${titleId}-${category}`}>
                <h3 id={`${titleId}-${category}`}>{requestCategories[category]}</h3>
                {group.map((item) => {
                  const fieldId = `${titleId}-${visible.indexOf(item)}`;
                  const issue = problem?.lineId === item.lineId ? problem.message : null;
                  return (
                    <div className={styles.item} key={item.lineId}>
                      <div className={styles.itemHeader}>
                        <label htmlFor={fieldId}>{requestTransaction(item)}</label>
                        {!readOnly && (
                          <button type="button" className={styles.remove} disabled={busy}
                            aria-label={`Remove question for ${requestTransaction(item)}`} onClick={() => remove(item.lineId)}>
                            <Trash2 size={16} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                      {item.state === "already_resolved" && <p className={styles.resolved}>Already resolved</p>}
                      <textarea id={fieldId} value={item.question} rows={3} disabled={busy}
                        readOnly={readOnly || item.state === "already_resolved"}
                        ref={(input) => {
                          if (input) inputs.current.set(item.lineId, input);
                          else inputs.current.delete(item.lineId);
                        }}
                        aria-invalid={!!issue} aria-describedby={issue ? `${fieldId}-error` : undefined}
                        onChange={(event) => update(item.lineId, event.currentTarget.value)} />
                      {issue && <p className={styles.error} id={`${fieldId}-error`} role="alert">{issue}</p>}
                    </div>
                  );
                })}
              </section>
            );
          })}
          {!outstanding && action !== "suggest" && <p className={styles.notice}>There are no outstanding questions in this draft.</p>}
          {!readOnly && (
            <button type="button" ref={addButton} className={styles.button} disabled={busy || !addable.length}
              onClick={() => void addOutstanding(addable.map(({ id }) => id))}>
              <Plus size={16} aria-hidden="true" /> Add outstanding{addable.length > 0 && ` (${addable.length})`}
            </button>
          )}
        </div>

        <footer className={styles.footer}>
          {problem && !visible.some(({ lineId }) => lineId === problem.lineId) && (
            <p className={styles.error} role="alert">{problem.message}</p>
          )}
          <p role="status" className={styles.status}>
            {action === "suggest" ? "Preparing questions…" : action === "save" ? "Saving draft…"
              : action === "email" ? "Preparing email…" : notice}
          </p>
          {!readOnly && (
            <div className={styles.actions}>
              <button type="button" className={`${styles.button} ${styles.primary}`} disabled={busy} onClick={() => void save()}>
                <Save size={16} aria-hidden="true" /> Save draft
              </button>
              <button type="button" className={styles.button} disabled={busy || !outstanding} onClick={() => void email()}>
                <Mail size={16} aria-hidden="true" /> Send via email
              </button>
              <button type="button" className={styles.button} disabled>Send via WhatsApp</button>
            </div>
          )}
        </footer>
      </SheetContent>
    </Sheet>
  );
}
