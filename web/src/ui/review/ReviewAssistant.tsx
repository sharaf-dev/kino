"use client";

import { Smile, X } from "lucide-react";
import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { AssistantDraftItem, AssistantMessage, AssistantPrivacy, AssistantRunInput, AssistantThread } from "../../review/assistant";
import type { ReviewSnapshot } from "../../review/contract";
import type { AssistantDraftSelection } from "./RequestAction";
import styles from "./ReviewAssistant.module.css";

type Props = {
  snapshot: ReviewSnapshot;
  settled: boolean;
  draftBusy: boolean;
  onLine: (id: string) => void;
  onDraft: (selection: AssistantDraftSelection) => void;
  onRefresh: () => void;
};
type Failure = { text: string; input?: AssistantRunInput };
type RequestError = Error & { status: number };
type ProposalEdit = { text?: string; included?: boolean };

async function requestThread(endpoint: string, signal: AbortSignal, input?: AssistantRunInput): Promise<AssistantThread> {
  const response = await fetch(endpoint, {
    signal, cache: "no-store", credentials: "same-origin", mode: "same-origin",
    ...(input && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }),
  });
  if (response.status === 401) throw Object.assign(new Error("Sign in again to use Kino."), { status: 401 });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
    throw Object.assign(new Error(body?.error?.message || "Kino could not complete this request. Try again."), { status: response.status });
  }
  return response.json();
}

function author(message: AssistantMessage) {
  return message.role === "user" ? "You" : message.mode === "review" ? "Month review" : "Kino";
}

export function ReviewAssistant({ snapshot, settled, draftBusy, onLine, onDraft, onRefresh }: Props) {
  const { companyId, period, revision } = snapshot;
  const base = `/api/reviews/${encodeURIComponent(companyId)}/${encodeURIComponent(period)}`;
  const endpoint = base + "/assistant";
  const panelId = useId();
  const titleId = useId();
  const inputId = useId();
  const hintId = useId();
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [thread, setThread] = useState<AssistantThread>();
  const [running, setRunning] = useState<AssistantRunInput>();
  const [failure, setFailure] = useState<Failure>();
  const [attempt, setAttempt] = useState(0);
  const [preview, setPreview] = useState<{ privacy: AssistantPrivacy; earlier: boolean; revision: number }>();
  const [proposalEdits, setProposalEdits] = useState<{ key: string; items: Record<string, ProposalEdit> }>();
  const launcher = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);
  const scroll = useRef<HTMLDivElement>(null);
  const task = useRef<AbortController | null>(null);
  const seen = useRef(new Set<string>());
  const current = thread?.revision === revision ? thread : undefined;
  const canReview = !!snapshot.statement && snapshot.rows.length > 0 && settled;
  const proofFirst = !snapshot.statement && snapshot.files.some(({ kind, storage }) => kind === "proof" && storage === "available");
  const refresh = useEffectEvent(onRefresh);

  useEffect(() => {
    const controller = new AbortController();
    void requestThread(endpoint, controller.signal).then((next) => {
      if (controller.signal.aborted) return;
      setRunning(undefined);
      setFailure(undefined);
      setThread(next);
      if (next.revision !== revision) refresh();
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) {
        setRunning(undefined);
        setFailure({ text: reason instanceof Error ? reason.message : "The conversation could not be loaded." });
      }
    });
    return () => {
      controller.abort();
      task.current?.abort();
      task.current = null;
    };
  }, [endpoint, revision, attempt]);

  async function run(command: AssistantRunInput) {
    if (task.current || !current || (command.mode === "review" && !canReview)) return;
    const controller = new AbortController();
    task.current = controller;
    setRunning(command);
    setFailure(undefined);
    try {
      const next = await requestThread(endpoint, controller.signal, command);
      if (controller.signal.aborted || task.current !== controller) return;
      if (next.revision === revision) setThread(next);
      else onRefresh();
    } catch (reason) {
      if (controller.signal.aborted || task.current !== controller) return;
      if ((reason as RequestError).status === 409) onRefresh();
      setFailure({ input: command, text: reason instanceof Error ? reason.message : "Try again." });
    } finally {
      if (task.current === controller) {
        task.current = null;
        setRunning(undefined);
      }
    }
  }

  function startReview() {
    if (!current) return;
    seen.current.add(current.evidenceKey);
    setOpen(true);
    void run({ mode: "review", requestId: `review-${current.evidenceKey}`, expectedRevision: revision });
  }
  const autoReview = useEffectEvent(() => {
    if (!current || !canReview || failure || task.current ||
        current.messages.some((message) => message.mode === "review") || seen.current.has(current.evidenceKey)) return;
    startReview();
  });
  useEffect(() => {
    const timer = setTimeout(() => autoReview(), 0);
    return () => clearTimeout(timer);
  }, [current, canReview, running, failure]);

  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  useEffect(() => {
    if (current?.messages.some((message) => message.mode === "chat") && scroll.current) {
      scroll.current.scrollTop = scroll.current.scrollHeight;
    }
  }, [current, open]);

  function close() {
    setOpen(false);
    launcher.current?.focus();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!question.trim() || !current || task.current) return;
    void run({ mode: "chat", requestId: crypto.randomUUID(), expectedRevision: revision, question: question.trim() });
    setQuestion("");
  }

  function sendOnEnter(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    if (composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    event.preventDefault();
    if (!event.repeat) event.currentTarget.form?.requestSubmit();
  }

  const periodName = new Intl.DateTimeFormat("en-MY", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(period + "-01T00:00Z"));
  const eligible = new Map(snapshot.rows.filter((row) => row.reviewCategory !== null).map((row) => [row.id, row]));
  const proposed = new Map<string, AssistantDraftItem>();
  for (const message of current?.messages ?? []) {
    for (const item of message.draftItems ?? []) {
      if (eligible.has(item.id)) proposed.set(item.id, item);
    }
  }
  const proposalKey = `${revision}:${current?.evidenceKey ?? ""}`;
  const edits = proposalEdits?.key === proposalKey ? proposalEdits.items : {};
  function editProposal(id: string, edit: ProposalEdit) {
    setProposalEdits((previous) => {
      const items = previous?.key === proposalKey ? previous.items : {};
      return { key: proposalKey, items: { ...items, [id]: { ...items[id], ...edit } } };
    });
  }
  const proposal = [...proposed.values()].map((item) => ({
    id: item.id,
    text: edits[item.id]?.text ?? item.text,
    included: edits[item.id]?.included ?? !snapshot.draftAvailable,
  }));
  const included = proposal.filter((item) => item.included);
  const retry = failure && (() => {
    if (failure.input && failure.input.expectedRevision === revision) void run(failure.input);
    else setAttempt((value) => value + 1);
  });

  return <div className={styles.widget}>
    <button ref={launcher} type="button" aria-label="Kino assistant" aria-controls={panelId} aria-expanded={open}
      className={styles.launcher} onClick={() => open ? close() : setOpen(true)}><Smile aria-hidden="true" size={26} /></button>
    {open && <aside id={panelId} aria-labelledby={titleId} className={styles.panel} onKeyDown={(event) => {
      if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); close(); }
    }}>
      <header className={styles.header}>
        <Smile aria-hidden="true" size={24} />
        <div><h2 id={titleId}>Kino assistant</h2><p>{snapshot.company.name} · {periodName}</p></div>
        <button type="button" aria-label="Close Kino assistant" onClick={close}><X aria-hidden="true" size={18} /></button>
      </header>
      <div ref={scroll} className={styles.scroll}>
        <p role="status" className={styles.status}>{failure?.text || (running ? (running.mode === "review" ? "Reviewing this month…" : "Checking your question…")
          : !settled ? "Waiting for the evidence checks to finish…" : !current ? "Loading the conversation…" : "")}</p>
        {failure && <button type="button" className={styles.action} onClick={retry} disabled={!!running || failure.input?.mode === "review" && !canReview}>
          {failure.input ? failure.input.mode === "review" ? "Retry review" : "Retry question" : "Retry conversation"}
        </button>}
        {!!current?.earlierMessages.length && <details className={styles.archive}>
          <summary>Earlier evidence</summary>
          <p>These replies refer to earlier versions of the evidence.</p>
          <div className={styles.messages}>{current.earlierMessages.map((message) => <article key={message.id} className={styles.message}>
            <h3>{author(message)}</h3><p>{message.content}</p>
            {message.privacy && <button type="button" className={styles.action} onClick={() => setPreview({ privacy: message.privacy!, earlier: true, revision })}>What the AI saw then</button>}
          </article>)}</div>
        </details>}
        <div role="log" aria-label="Accounting conversation" className={styles.messages}>
          {!current?.messages.length && <p>Hi! 👋 I’m Kino.{proofFirst ? "" : snapshot.rows.length
            ? " I can help you check a flagged payment or work out what to ask your client."
            : " I can show you how to add a bank statement and supporting documents."}</p>}
          {current?.messages.map((message) => <article key={message.id} className={styles.message} data-role={message.role}>
            <h3>{author(message)}</h3><p>{message.content}</p>
            <div className={styles.references}>
              {message.transactionIds?.map((id) => {
                const row = snapshot.rows.find((entry) => entry.id === id);
                return row && <button key={id} type="button" className={styles.action} onClick={() => onLine(id)}>{row.description} · {row.date}</button>;
              })}
              {message.documentIds?.map((id) => {
                const file = snapshot.files.find((entry) => entry.fileVersionId === id && entry.storage === "available");
                return file && <a key={id} className={styles.action} download
                  href={`${base}/files/${encodeURIComponent(id)}/original`}>{file.filename}</a>;
              })}
              {message.privacy && <button type="button" className={styles.action} onClick={() => setPreview({ privacy: message.privacy!, earlier: false, revision })}>What the AI sees</button>}
            </div>
          </article>)}
        </div>
        {proofFirst && <p role="status" className={styles.status}>Your supporting files are here. Add the bank statement for this month so I can match them to its transactions.</p>}
        {current && canReview && !running && !failure && !current.messages.some((item) => item.mode === "review") &&
          <button type="button" className={styles.action} onClick={startReview}>Review this month</button>}
        {snapshot.allowedActions.editDraft && proposal.length > 0 && <section className={styles.proposal}>
          <h3>Proposed client request</h3>
          {snapshot.draftAvailable && <p>Saved questions keep their wording. Select any new questions you want to add.</p>}
          {proposal.map((item) => {
            const row = eligible.get(item.id)!;
            const label = `${row.description} · ${row.date}`;
            return <div key={item.id} className={styles.proposedQuestion}>
              <label><input type="checkbox" checked={item.included} disabled={draftBusy}
                onChange={(event) => editProposal(item.id, { included: event.target.checked })} /> Include question for {label}</label>
              <label>Question for {label}
                <textarea rows={2} value={item.text} disabled={draftBusy || !item.included}
                  onChange={(event) => editProposal(item.id, { text: event.target.value })} />
              </label>
            </div>;
          })}
          <button className={styles.primary} type="button"
            disabled={draftBusy || !settled || (!snapshot.draftAvailable && !included.length) || included.some(({ text }) => !text.trim())}
            onClick={() => onDraft({
              items: included.map(({ id, text }) => ({ id, text })),
              explicitIds: new Set(included.filter(({ id }) => edits[id]?.included === true).map(({ id }) => id)),
            })}>Use draft</button>
        </section>}
      </div>
      <form className={styles.form} onSubmit={submit}>
        <label htmlFor={inputId}>Ask Kino</label>
        <textarea id={inputId} ref={input} required maxLength={2000} rows={2} value={question}
          aria-describedby={hintId} placeholder="What can you help me with?" onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={sendOnEnter} onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }} />
        <small id={hintId}>Enter to send · Shift+Enter for a new line</small>
        <button className={styles.primary} type="submit" disabled={!question.trim() || !!running || !current}>Send question</button>
      </form>
    </aside>}
    {preview?.revision === revision && <PrivacyPreview privacy={preview.privacy} earlier={preview.earlier} onClose={() => setPreview(undefined)} />}
  </div>;
}

function PrivacyPreview({ privacy, earlier, onClose }: { privacy: AssistantPrivacy; earlier: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const node = dialog.current;
    const opener = document.activeElement;
    node?.showModal();
    return () => { node?.close(); if (opener instanceof HTMLElement && opener.isConnected) opener.focus(); };
  }, []);
  return <dialog ref={dialog} aria-labelledby={heading} className={styles.privacy}
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header className={styles.header}>
      <h2 id={heading}>{earlier ? "What the AI saw then" : "What the AI sees"}</h2>
      <button type="button" onClick={onClose}>Close</button>
    </header>
    {privacy.local ? <p>Kino answered this question locally. No model request was made.</p>
      : <pre tabIndex={0}>{JSON.stringify(privacy, null, 2)}</pre>}
  </dialog>;
}
