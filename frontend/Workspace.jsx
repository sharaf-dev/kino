"use client";

import { useEffect, useRef, useState } from "react";
import "./workspace.css";

const money = new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR" });
const monthLabel = (period) => new Intl.DateTimeFormat("en-MY", {
  month: "long", year: "numeric", timeZone: "UTC",
}).format(new Date(period + "-01T00:00Z"));
const statuses = {
  matched: "Matched", missing: "Missing proof", partial: "Partly matched", notExpected: "No proof expected",
  assumed: "Assumption recorded", resolved: "Resolved", dismissed: "Dismissed",
};
const newId = () => crypto.randomUUID();
const scope = ({ company, period, revision, selection }) => ({ companyId: company.id, period, revision, selection });
const sameRevision = (a, b) => a?.selection === b?.selection && a?.revision === b?.revision;
const proofTypes = ["Sales invoice", "Supplier invoice", "Receipt", "Bill", "Payment voucher", "Delivery order", "Quotation", "Other"];

async function request(path, body, signal) {
  const response = await fetch(path, {
    cache: "no-store",
    signal,
    ...(body && {
      method: "POST",
      ...(body instanceof FormData
        ? { body }
        : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || "Kino could not complete this request. Please try again."), { status: response.status });
  return data;
}

function Dialog({ title, onClose, drawer, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const node = ref.current;
    node.showModal();
    return () => node.close();
  }, []);
  const id = drawer ? "request-drawer-title" : "detail-title";
  return (
    <dialog ref={ref} id={drawer ? "request-drawer" : "modal"} aria-labelledby={id}
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header className={drawer ? "drawer-head" : "dialog-head"}>
        <h2 id={id}>{title}</h2>
        <button className="button close" onClick={onClose}>Close</button>
      </header>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}

function FileLink({ doc, snapshot }) {
  if (!doc.fileId) return null;
  const query = new URLSearchParams({ companyId: snapshot.company.id, period: snapshot.period });
  return <a className="button" href={`/api/files/${encodeURIComponent(doc.fileId)}?${query}`} target="_blank" rel="noreferrer">Open original</a>;
}

function Transaction({ row, snapshot, change, openDocument, busy }) {
  const [note, setNote] = useState(row.note || "");
  const [error, setError] = useState("");
  return <>
    <p><strong>{money.format(Math.abs(row.amount))}</strong> {row.amount < 0 ? "paid" : "received"} · {row.date} · {row.ref}</p>
    <p>{row.category} · {statuses[row.status]}</p>
    {row.flags.map(([label, reason]) => <p className="notice warn" key={label}><strong>{label}</strong><br />{reason}</p>)}
    <h3>Supporting documents</h3>
    {row.documents.length
      ? row.documents.map((doc) => <div className="actions" key={doc.id}>
          <button className="button" onClick={() => openDocument(doc.id)}>{doc.type} {doc.number}</button>
          <FileLink doc={doc} snapshot={snapshot} />
        </div>)
      : <p className="detail-copy">No linked payment proof. Check Documents or request a final invoice, receipt, or payment explanation.</p>}
    {row.decision && <p className="notice">{statuses[row.decision]}{row.note && ` · ${row.note}`}</p>}
    {!snapshot.signed && row.needs && <form className="stack" onSubmit={(event) => {
      event.preventDefault();
      if (!note.trim()) return setError("Record what you verified or explain the decision.");
      change(event.nativeEvent.submitter.value, note.trim());
    }}>
      <label className="field">Review note<textarea value={note} onChange={(event) => { setNote(event.target.value); setError(""); }} /></label>
      {error && <p role="alert" className="notice warn">{error}</p>}
      <div className="actions">
        <button className="button" value="assumed" disabled={busy}>Record assumption</button>
        <button className="button" value="dismissed" disabled={busy}>Dismiss</button>
        <button className="button primary" value="resolved" disabled={busy}>Resolve</button>
      </div>
    </form>}
  </>;
}

function Upload({ kind, hasStatement, submit, busy }) {
  const [submission, setSubmission] = useState(null);
  const proof = kind === "proof";
  function prepare(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const file = data.get("file");
    const metadata = {
      type: data.get("type"), party: data.get("party")?.trim(), number: data.get("number")?.trim(),
      date: data.get("date"), amount: Number(data.get("amount")), signed: data.has("signed"),
    };
    const prepared = { file, metadata: proof && data.get("verified") ? metadata : null, requestId: newId() };
    setSubmission(prepared);
    if (proof || !hasStatement) submit(prepared);
  }
  const [verified, setVerified] = useState(false);
  return <>
    <p className="notice">This workspace uses synthetic data. Upload synthetic files only.</p>
    <form className="stack" onSubmit={prepare}>
      <label className="upload">{proof ? "PDF, JPEG or PNG supporting file" : "CIMB six-column CSV statement"}
        <input type="file" name="file" required accept={proof ? ".pdf,.jpg,.jpeg,.png" : ".csv,text/csv"} onChange={() => setSubmission(null)} />
      </label>
      {proof && <>
        <label><input type="checkbox" name="verified" checked={verified} onChange={(event) => { setVerified(event.target.checked); setSubmission(null); }} /> I verified the fields against the original</label>
        {verified && <div className="fields" onChange={() => setSubmission(null)}>
          <label className="field">Document type<select name="type">{proofTypes.map((type) => <option key={type}>{type}</option>)}</select></label>
          <label className="field">Document number<input name="number" required /></label>
          <label className="field">Party<input name="party" required /></label>
          <label className="field">Document date<input type="date" name="date" required /></label>
          <label className="field">Amount (RM)<input type="number" min="0" step=".01" name="amount" required /></label>
          <label><input type="checkbox" name="signed" /> Approval signature present</label>
        </div>}
        {!verified && <p className="detail-copy">Unverified proof stays in Documents marked Needs attention.</p>}
      </>}
      {submission && hasStatement && !proof
        ? <div className="notice warn stack">
            <p>Replace the current statement with {submission.file.name}? This clears the existing transaction decisions and client request. Uploaded proof stays in this month.</p>
            <div className="actions"><button type="button" className="button" onClick={() => setSubmission(null)}>Keep current statement</button>
            <button type="button" className="button primary" disabled={busy} onClick={() => submit(submission, true)}>Replace statement</button></div>
          </div>
        : submission
          ? <button type="button" className="button primary" disabled={busy} onClick={() => submit(submission)}>{busy ? "Importing file…" : "Retry import"}</button>
          : <button className="button primary" disabled={busy}>{proof ? "Upload proof" : "Import statement"}</button>}
    </form>
    {busy && <p role="status">Saving the original and checking the month…</p>}
  </>;
}

function changedQuestions(baseline, items) {
  return Object.entries(items).filter(([id, text]) => text !== baseline[id]);
}

function DraftEditor({ snapshot, items, baseline, setItems, action, merge, busy }) {
  const locked = snapshot.signed || snapshot.approved;
  const included = Object.entries(locked ? snapshot.items : items).filter(([, value]) => value !== "");
  const excluded = snapshot.rows.filter((row) => row.open && !items[row.id]);
  const changed = changedQuestions(baseline.items, items);
  const dirty = changed.length > 0;
  const outdated = snapshot.version !== baseline.version;
  const overlapping = changed.filter(([id, value]) => baseline.items[id] !== snapshot.items[id] && value !== snapshot.items[id]);
  return <>
    <p className="detail-copy">{snapshot.company.name} · {monthLabel(snapshot.period)}</p>
    {locked && <p className="notice">{snapshot.signed ? "This month is signed off." : "This request is approved."}</p>}
    {!locked && outdated && <div className="notice warn stack">
      <p>The workspace changed while this draft was open. Reload the latest draft before saving or approving.</p>
      {overlapping.length > 0 && <>
        <p>These questions changed in both sessions:</p>
        <ul>{overlapping.map(([id]) => {
          const row = snapshot.rows.find((entry) => entry.id === id);
          return <li key={id}><strong>{row?.party || "Payment"} · {row?.date}</strong><br />Latest saved question: {snapshot.items[id] || "Removed"}</li>;
        })}</ul>
      </>}
      <div className="actions">
        <button className="button" disabled={busy} onClick={() => merge(false)}>{overlapping.length ? "Use saved text for conflicts" : "Merge latest draft"}</button>
        {overlapping.length > 0 && <button className="button" disabled={busy} onClick={() => merge(true)}>Keep my text for conflicts</button>}
      </div>
    </div>}
    {!included.length && <p>No questions in the client request.</p>}
    {included.map(([id, value]) => {
      const row = snapshot.rows.find((entry) => entry.id === id);
      return <div className="request-group" key={id}>
        <label className="field">{row?.party || "Payment"} · {row?.date}
          <textarea value={value} readOnly={locked || busy} onChange={(event) => setItems({ ...items, [id]: event.target.value || " " })} />
        </label>
        {!locked && <button className="button" disabled={busy} aria-label={`Remove question for ${row?.party || "payment"} ${row?.date || ""}`} onClick={() => setItems({ ...items, [id]: "" })}>Remove question</button>}
      </div>;
    })}
    {!locked && excluded.length > 0 && <details>
      <summary>Add a question from the review queue</summary>
      <ul className="draft-options">{excluded.map((row) => <li key={row.id}>
        <button className="table-link" disabled={busy} onClick={() => setItems({ ...items, [row.id]:
          `Could you confirm the purpose and provide the final invoice or receipt for ${row.party}, ${money.format(Math.abs(row.amount))} on ${row.date}?`,
        })}>{row.party} · {row.date}</button>
      </li>)}</ul>
    </details>}
    {!locked && <div className="actions">
      <button className="button primary" disabled={busy || !dirty || outdated} onClick={() => action("saveDraft", changed)}>Save draft</button>
      <button className="button" disabled={busy || dirty || outdated || !included.length} onClick={() => action("approve")}>Approve request</button>
    </div>}
  </>;
}

function Chat({ snapshot, open, setOpen, run, running, failure, showDetail, edits, setEdits, useDraft, busy }) {
  const toggle = useRef(null);
  const input = useRef(null);
  const scroll = useRef(null);
  const composing = useRef(false);
  const [question, setQuestion] = useState("");
  const locked = snapshot.approved || snapshot.signed;
  const proposal = snapshot.proposal
    .filter((item) => !Object.hasOwn(snapshot.items, item.id))
    .map((item) => ({ ...item, ...edits[item.id] }));
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  useEffect(() => {
    if (!open) return;
    function escape(event) {
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) close();
    }
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [open, setOpen]);
  useEffect(() => {
    if (scroll.current && snapshot.messages.some((message) => message.mode === "chat")) {
      scroll.current.scrollTop = scroll.current.scrollHeight;
    }
  }, [snapshot.messages, open]);
  function close() {
    setOpen(false);
    toggle.current?.focus();
  }
  function sendOnEnter(event) {
    if (event.key !== "Enter" || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    if (composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    event.preventDefault();
    if (!event.repeat && !running && !busy && question.trim()) event.currentTarget.form?.requestSubmit();
  }
  return <div id="assistant-widget">
    <button type="button" ref={toggle} id="assistant-toggle" aria-label="Kino assistant" aria-controls="assistant-panel"
      aria-expanded={open} onClick={() => open ? close() : setOpen(true)}>
      <span className="kino-face" aria-hidden="true"><span className="kino-smile" /></span>
    </button>
    <aside id="assistant-panel" className="panel" aria-labelledby="assistant-title" hidden={!open}>
      <header className="assistant-head">
        <span className="assistant-avatar" aria-hidden="true"><span className="kino-face"><span className="kino-smile" /></span></span>
        <div><h2 id="assistant-title">Kino assistant</h2><p>{snapshot.company.name} · {monthLabel(snapshot.period)}</p></div>
        <button className="assistant-dismiss" aria-label="Close Kino assistant" onClick={close}>×</button>
      </header>
      <div className="assistant-scroll" ref={scroll}>
        <p id="assistant-status" role="status">{running ? (running.mode === "review" ? "Reviewing this month…" : "Kino is checking your question…") : failure?.text}</p>
        {failure && <button className="button" onClick={() => run(failure.command)} disabled={busy || !!running}>Retry {failure.command.mode === "chat" ? "question" : "review"}</button>}
        {(snapshot.earlierMessages?.length ?? 0) > 0 && <details className="assistant-archive">
          <summary>Earlier evidence</summary>
          <p className="ref">These replies refer to records as they were before the latest change.</p>
          <div className="assistant-archive-messages">
            {snapshot.earlierMessages.map((message) => <article key={message.id}
              className={`assistant-message ${message.role === "user" ? "from-accountant" : ""}`}>
              <h3>{message.role === "user" ? "You" : message.mode === "review" ? "Month review" : "Kino"}</h3>
              <p>{message.content}</p>
              {message.privacy && <div className="assistant-evidence">
                <button className="button" onClick={() => showDetail({
                  type: "privacy", privacy: message.privacy, historical: true,
                })}>What the AI saw then</button>
              </div>}
            </article>)}
          </div>
        </details>}
        <div id="assistant-history" role="log" aria-label="Accounting conversation" aria-live="polite">
          {!snapshot.messages.length && <p>Hi! 👋 I’m Kino. {snapshot.rows.length
            ? "I can help you check a flagged payment or work out what to ask your client."
            : "I can show you how to add a bank statement and supporting documents."}</p>}
          {snapshot.messages.map((message) => <article key={message.id}
            className={`assistant-message ${message.role === "user" ? "from-accountant" : ""}`}>
            <h3>{message.role === "user" ? "You" : message.mode === "review" ? "Month review" : "Kino"}</h3>
            <p>{message.content}</p>
            <div className="assistant-evidence">
              {message.transactionIds?.map((id) => {
                const row = snapshot.rows.find((entry) => entry.id === id);
                return row && <button key={id} className="button" onClick={() => showDetail({ type: "transaction", id })}>{row.party} · {row.date}</button>;
              })}
              {message.documentIds?.map((id) => {
                const doc = snapshot.docs.find((entry) => entry.id === id);
                return doc && <button key={id} className="button" onClick={() => showDetail({ type: "document", id })}>{doc.type} · {doc.number || doc.file}</button>;
              })}
              {message.privacy && <button className="button" onClick={() => showDetail({ type: "privacy", privacy: message.privacy })}>What the AI sees</button>}
            </div>
          </article>)}
        </div>
        {snapshot.rows.length > 0 && !failure && !running && !snapshot.messages.some((message) => message.mode === "review")
          && <div id="assistant-actions"><button className="button" disabled={busy}
            onClick={() => run({ mode: "review", requestId: "review" })}>Review this month</button></div>}
        <div id="assistant-proposal">{!locked && proposal.length > 0 && <>
          <h3>Proposed client request</h3>
          <details open>
            <summary>Edit questions before using this draft</summary>
            {proposal.map((item) => {
              const row = snapshot.rows.find((entry) => entry.id === item.id);
              return <div className="assistant-draft-item" key={item.id}>
                <label>{row?.party || "Payment"} · {row?.date}
                  <textarea disabled={item.removed} readOnly={busy} value={item.text} onChange={(event) => {
                    setEdits({ ...edits, [item.id]: { text: event.target.value, removed: false } });
                  }} />
                </label>
                <label><input type="checkbox" checked={Boolean(item.removed)} disabled={busy} onChange={(event) => {
                  setEdits({ ...edits, [item.id]: { text: item.text, removed: event.target.checked } });
                }} /> Remove question</label>
              </div>;
            })}
          </details>
          <button className="button primary" disabled={busy || proposal.some((item) => !item.removed && !item.text.trim())} onClick={() => useDraft(proposal)}>Use draft</button>
        </>}</div>
      </div>
      <form id="assistant-form" onSubmit={(event) => {
        event.preventDefault();
        if (!question.trim() || running || busy) return;
        run({ mode: "chat", requestId: newId(), question: question.trim() });
        setQuestion("");
      }}>
        <label htmlFor="assistant-question">Ask Kino</label>
        <textarea id="assistant-question" ref={input} maxLength={2000} rows={2} placeholder="What can you help me with?" required value={question}
          aria-describedby="assistant-question-hint" onChange={(event) => setQuestion(event.target.value)} onKeyDown={sendOnEnter}
          onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }} />
        <small id="assistant-question-hint" className="ref">Enter to send · Shift+Enter for a new line</small>
        <button className="button primary" disabled={busy || !!running || !question.trim()}>Send question</button>
      </form>
    </aside>
  </div>;
}
export default function Workspace() {
  const active = useRef(null);
  const task = useRef(null);
  const mutation = useRef(false);
  const [snapshot, setSnapshot] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [view, setView] = useState("Month-end review");
  const [dialog, setDialog] = useState(null);
  const [filter, setFilter] = useState("attention");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [open, setOpen] = useState(false);
  const [running, setRunning] = useState(null);
  const [failure, setFailure] = useState(null);
  const [edits, setEdits] = useState({});
  const [draft, setDraft] = useState({});
  const [draftBaseline, setDraftBaseline] = useState(null);

  function display(next, { keepRun = false } = {}) {
    const previous = active.current;
    if (previous?.selection === next.selection && previous.version > next.version) return previous;
    if (previous && !sameRevision(previous, next)) {
      if (!keepRun) {
        task.current?.controller.abort();
        task.current = null;
        setRunning(null);
      }
      setFailure(null);
    }
    if (previous && previous.selection !== next.selection) {
      setEdits({});
      setDraft({});
      setDraftBaseline(null);
      setDialog(null);
      setFilter("attention");
      setQuery("");
      setCategory("");
    }
    if (previous && previous.selection === next.selection && previous.statementFileId !== next.statementFileId) {
      setEdits({});
      setDraft({});
      setDraftBaseline(null);
      setDialog((current) => current?.type === "draft" ? null : current);
    }
    active.current = next;
    setSnapshot(next);
    return next;
  }

  function load(signal) {
    setError("");
    request("/api/workspace", undefined, signal).then(display).catch((reason) => {
      if (reason.name !== "AbortError") setError(reason.message);
    });
  }

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => {
      controller.abort();
      task.current?.controller.abort();
    };
  }, []);

  async function run(command, start = active.current) {
    if (!start || task.current || !sameRevision(start, active.current)) return;
    const controller = new AbortController();
    const pending = { command, controller };
    task.current = pending;
    setRunning(command);
    setFailure(null);
    try {
      const next = await request("/api/assistant/run", { ...scope(start), ...command }, controller.signal);
      if (task.current !== pending || !sameRevision(start, active.current)) return;
      if (sameRevision(start, next) && next.version >= active.current.version) display(next, { keepRun: true });
    } catch (reason) {
      if (task.current !== pending || !sameRevision(start, active.current) || reason.name === "AbortError") return;
      setFailure({ command, text: reason.message });
      if (reason.status === 409 && !mutation.current) {
        try {
          const next = await request("/api/workspace", undefined, controller.signal);
          if (task.current === pending && sameRevision(start, active.current) && !mutation.current) display(next);
        } catch {
          // Keep the original conflict visible if refreshing the current scope also fails.
        }
      }
    } finally {
      if (task.current === pending) {
        task.current = null;
        setRunning(null);
      }
    }
  }

  async function write(path, body, { review = false, success, then } = {}) {
    if (mutation.current) return;
    mutation.current = true;
    setBusy(true);
    setError("");
    setStatus("");
    const start = active.current;
    try {
      const next = display(await request(path, body));
      if (success) setStatus(success);
      then?.(next);
      if (review && !sameRevision(start, next)) {
        setOpen(true);
        run({ mode: "review", requestId: "review" }, next);
      }
    } catch (reason) {
      if (reason.status === 409) {
        try {
          display(await request("/api/workspace"));
        } catch {
          // Retain the current view and report the original conflict.
        }
      }
      setError(reason.message);
    } finally {
      mutation.current = false;
      setBusy(false);
    }
  }

  function change(action, data, options) {
    return write("/api/workspace", { ...scope(active.current), action, ...data }, options);
  }

  function sample(confirmed = false) {
    change("sample", { confirmed }, {
      review: true, success: "November sample loaded.",
      then: () => { setDialog(null); setFilter("attention"); setEdits({}); },
    });
  }

  function upload(kind, { file, metadata, requestId }, confirmed = false, replaceId) {
    const data = new FormData();
    for (const [key, value] of Object.entries({ ...scope(active.current), kind, file, requestId, confirmed: String(confirmed) })) {
      data.set(key, value);
    }
    if (metadata) data.set("metadata", JSON.stringify(metadata));
    if (replaceId) data.set("replaceId", replaceId);
    write("/api/workspace/import", data, {
      review: true, success: kind === "statement" ? "Bank statement imported." : "Supporting file saved.",
      then: () => { setDialog(null); if (kind === "statement") setEdits({}); },
    });
  }

  function draftAction(action, entries = []) {
    if (entries.some(([, text]) => text && !text.trim())) {
      setError("Enter each question or remove it before saving.");
      return;
    }
    change(action, { items: entries.map(([id, text]) => ({ id, text })), version: draftBaseline.version }, {
      success: action === "saveDraft" ? "Draft saved." : "Request approved.",
      then: (next) => { setDraft(next.items); setDraftBaseline(next); },
    });
  }

  function mergeDraft(keepMine) {
    const current = active.current;
    const retained = changedQuestions(draftBaseline.items, draft).filter(([id]) => {
      return keepMine || current.items[id] === draftBaseline.items[id];
    });
    setDraft({ ...current.items, ...Object.fromEntries(retained) });
    setDraftBaseline(current);
    setError("");
  }

  function showDraft(base = active.current) {
    setDraft(base.items);
    setDraftBaseline(base);
    setDialog({ type: "draft" });
  }

  function useDraft(proposal) {
    change("useDraft", {
      items: proposal.filter((item) => !item.removed).map(({ id, text }) => ({ id, text: text.trim() })),
      removedIds: proposal.filter((item) => item.removed).map((item) => item.id),
      version: active.current.version,
    }, { then: (next) => { setEdits({}); setOpen(false); showDraft(next); }, success: "Proposal added to the client request." });
  }

  if (!snapshot) return <main className="content">
    <h1>Kino</h1><p role={error ? "alert" : "status"}>{error || "Loading the accountant workspace…"}</p>
    {error && <button className="button" onClick={() => load()}>Retry workspace</button>}
  </main>;

  const { period, rows, docs, signed } = snapshot;
  const countOpen = rows.filter((row) => row.open).length;
  const missed = rows.filter((row) => row.open && ["missing", "partial"].includes(row.status)).length;
  const flagged = rows.filter((row) => row.open && !["missing", "partial"].includes(row.status) && row.flags.length).length;
  const ratio = rows.length ? Math.round(100 * (rows.length - countOpen) / rows.length) : 0;
  const filterText = query.trim().toLowerCase();
  const displayRows = rows.filter((row) => {
    const missing = ["missing", "partial"].includes(row.status);
    const inView = filter === "all" || (filter === "attention" && row.open)
      || (filter === "missing" && row.open && missing)
      || (filter === "flagged" && row.open && !missing && row.flags.length > 0)
      || (filter === "reviewed" && !row.open);
    return inView && (!category || category === row.category)
      && (!filterText || [row.party, row.ref, row.date, Math.abs(row.amount), money.format(Math.abs(row.amount)), ...row.flags.flat()]
        .some((value) => String(value).toLowerCase().includes(filterText)));
  });
  const row = dialog?.type === "transaction" && rows.find((entry) => entry.id === dialog.id);
  const doc = dialog?.type === "document" && docs.find((entry) => entry.id === dialog.id);
  const closeDialog = () => { setDialog(null); setError(""); };
  const banner = error ? <p className="notice warn" role="alert">{error}</p> : status ? <p className="notice" role="status">{status}</p> : null;
  const title = {
    transaction: row?.party, document: doc?.number || doc?.file || "Supporting document",
    privacy: dialog?.historical ? "What the AI saw then" : "What the AI sees",
    sample: "Replace this month with the sample?", sign: "Sign off this month?",
    draft: "Client request", statement: "Import bank statement", proof: "Upload supporting proof",
  }[dialog?.type];
  const privacy = dialog?.privacy ?? [...snapshot.messages].reverse().find((message) => message.privacy)?.privacy;
  const initial = snapshot.company.name.split(" ").slice(0, 2).map((word) => word[0]).join("");
  const canSample = snapshot.company.id === "primary" && period === "2026-11" && !snapshot.approved;
  const filters = [["attention", `Needs attention (${countOpen})`], ["all", "All transactions"], ["reviewed", "Clear or reviewed"]];
  if (filter === "missing") filters.push(["missing", "Missing proof"]);
  if (filter === "flagged") filters.push(["flagged", "Flagged"]);
  return <>
    <div className="layout">
      <aside className="sidebar">
        <div className="brand"><span className="brandmark" aria-hidden="true">✳</span><span>kino<span className="brand-period">.</span></span></div>
        <label className="workspace company-workspace"><span className="monogram" aria-hidden="true">{initial}</span>
          <span><small>Client workspace</small>
            <select aria-label="Company" value={snapshot.company.id} disabled={busy} onChange={(event) => {
              change("select", { companyId: event.target.value, period });
            }}>{snapshot.companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}</select>
          </span>
        </label>
        <nav aria-label="Workspace">
          <div className="nav-label">Workspace</div>
          {["Month-end review", "Documents", "Client request", "Activity"].map((section) =>
            <button key={section} className="nav-button" aria-current={view === section ? "page" : undefined} onClick={() => setView(section)}>
              <span aria-hidden="true">{{ "Month-end review": "▤", Documents: "▱", "Client request": "✉", Activity: "◷" }[section]}</span>{section}
              {section === "Month-end review" && countOpen > 0 && <span className="side-count">{countOpen}</span>}
            </button>)}
        </nav>
        <div className="sidebar-bottom">
          <div className="demo"><span />Synthetic demo data</div>
          <div className="profile"><span className="avatar">M</span><span><strong>Mei</strong><small>Accountant</small></span></div>
        </div>
      </aside>
      <main>
        <header className="top"><div className="crumb"><span>Workspace</span><span className="slash">/</span><strong>{view}</strong></div>
          <button className="button top-button" onClick={() => setDialog({ type: "privacy" })}>Privacy preview</button>
        </header>
        <div className="workspace-body"><div className="content">
          <div className="page-head">
            <div>
              <div className="period review-period">
                <label>Month <select aria-label="Month" value={period.slice(5)} disabled={busy} onChange={(event) => {
                  change("select", { period: period.slice(0, 5) + event.target.value });
                }}>{Array.from({ length: 12 }, (_, index) => {
                  const value = String(index + 1).padStart(2, "0");
                  return <option key={value} value={value}>{monthLabel(`2026-${value}`).replace(" 2026", "")}</option>;
                })}</select></label>
                <label>Year <input type="number" min="1900" max="9999" aria-label="Year" key={period} defaultValue={period.slice(0, 4)} disabled={busy}
                  onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
                  onBlur={(event) => {
                    const year = event.currentTarget.value;
                    if (/^[1-9]\d{3}$/.test(year) && event.currentTarget.validity.valid && year !== period.slice(0, 4)) {
                      change("select", { period: year + period.slice(4) });
                    } else event.currentTarget.value = period.slice(0, 4);
                  }} /></label>
              </div>
              <h1>{view}</h1>
              <p className="subtitle">{snapshot.company.name} · {monthLabel(period)}{view === "Month-end review" && " · CIMB bank statement"}</p>
            </div>
            {view === "Month-end review" && <div className="actions">
              {!signed && <details className="upload-menu">
                <summary role="button" className="button">Upload files <span aria-hidden="true">⌄</span></summary>
                <div className="upload-options">
                  {["statement", "proof"].map((kind) => <button key={kind} className="button" disabled={busy || (kind === "statement" && snapshot.approved)} onClick={(event) => {
                    event.currentTarget.closest("details").open = false;
                    setDialog({ type: kind });
                  }}>{kind === "statement" ? "Bank statement" : "Supporting files / proof"}</button>)}
                </div>
              </details>}
              {rows.length > 0 && <button className="button primary" onClick={() => showDraft()}>{snapshot.approved || signed ? "View client request" : "Draft client request"}</button>}
            </div>}
          </div>
          {!dialog && banner}
          {view === "Month-end review" && <>
            <section className="progress-card" aria-label="Review progress">
              <div><div className="progress-title">Review progress {signed && "· Signed off"}</div>
                <p className="progress-caption">{rows.length - countOpen} of {rows.length} bank transactions clear or reviewed</p>
                <div className="progress-track" aria-hidden="true"><i style={{ width: `${ratio}%` }} /></div>
              </div>
              <div className="progress-number">{ratio}%<small>complete</small></div>
            </section>
            <div className="metrics">
              {[
                ["Transactions", rows.length, "all", "▤"], ["Supporting documents", docs.length, "documents", "▱"],
                ["Missing proof", missed, "missing", "○"], ["Flagged", flagged, "flagged", "△"],
              ].map(([label, value, key, icon]) => <button className="metric" type="button" key={key} onClick={() => {
                if (key === "documents") setView("Documents");
                else { setFilter(key); setCategory(""); setQuery(""); }
              }}><span className="metric-label"><span aria-hidden="true" className={key === "flagged" ? "rose" : key === "missing" ? "amber" : ""}>{icon}</span>{label}</span><strong>{value}</strong></button>)}
            </div>
            {rows.length === 0 ? <section className="panel empty-month">
              <span className="upload-symbol" aria-hidden="true">↑</span><h2>Add your bank statement</h2>
              <p>{docs.length ? `${docs.length} supporting file(s) are waiting for this month’s statement.` : "Import the CIMB statement to start matching transactions against supporting documents."}</p>
              <div className="actions">
                <button className="button primary" disabled={busy || signed} onClick={() => setDialog({ type: "statement" })}>Import bank statement</button>
                {canSample && !signed && <button className="button" disabled={busy} onClick={() => docs.length ? setDialog({ type: "sample" }) : sample()}>Try sample month</button>}
              </div>
            </section> : <section className="panel">
              <div className="panel-head"><div><h2>Transactions</h2><p>{snapshot.source || "CIMB bank statement"} · Reconciled</p></div>
                <FileLink doc={{ fileId: snapshot.statementFileId }} snapshot={snapshot} />
              </div>
              <div className="filters">
                {filters.map(([value, label]) => <button key={value} className="chip" aria-pressed={value === filter} onClick={() => setFilter(value)}>{label}</button>)}
                <label className="category-picker">Category <select className="button" value={category} onChange={(event) => setCategory(event.target.value)}>
                  <option value="">All categories</option>
                  {[...new Set(rows.map((entry) => entry.category))].filter(Boolean).sort().map((entry) => <option key={entry}>{entry}</option>)}
                </select></label>
                <label className="search"><span aria-hidden="true">⌕</span><input type="search" aria-label="Search transactions" placeholder="Search transactions" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
              </div>
              <div className="table-scroll" tabIndex={0} role="region" aria-label="Bank transactions">
                <table><thead><tr><th scope="col">Date</th><th scope="col">Description</th><th scope="col">Amount</th><th scope="col">Evidence status</th><th scope="col">Review</th></tr></thead>
                  <tbody>{displayRows.map((entry) => <tr key={entry.id}>
                    <td>{entry.date}</td><td><strong>{entry.party}</strong><span className="ref">{entry.ref} · {entry.category}</span></td>
                    <td className={`amount ${entry.amount > 0 ? "positive" : ""}`}>{money.format(entry.amount)}</td>
                    <td><span className={`tag ${entry.open ? (entry.status === "missing" ? "missing" : "flagged") : "done"}`}>{statuses[entry.decision || entry.status]}</span>
                      {entry.flags.length > 0 && <span className="ref">{entry.flags.map(([label]) => label).join(", ")}</span>}</td>
                    <td><button className="table-link" aria-label={`Review ${entry.party} ${entry.date}`} onClick={() => setDialog({ type: "transaction", id: entry.id })}>Review</button></td>
                  </tr>)}</tbody>
                </table>
              </div>
              {!displayRows.length && <p className="empty">No transactions match these filters.</p>}
              <div className="panel-foot"><span>{displayRows.length} of {rows.length} transactions</span><div className="actions">
                {canSample && !signed && <button className="button" disabled={busy} onClick={() => setDialog({ type: "sample" })}>Reload sample month</button>}
                {!signed && <button className="button" disabled={busy || countOpen > 0} onClick={() => setDialog({ type: "sign" })}>Sign off month</button>}
              </div></div>
            </section>}
          </>}
          {view === "Documents" && <section className="panel">
            <div className="panel-head"><div><h2>Supporting documents</h2><p>{docs.length} files in this workspace</p></div>
              {!signed && <button className="button primary" onClick={() => setDialog({ type: "proof" })}>Upload proof</button>}
            </div>
            {docs.length ? <div className="table-scroll" tabIndex={0} role="region" aria-label="Supporting documents">
              <table><thead><tr><th scope="col">Document</th><th scope="col">Type</th><th scope="col">Evidence status</th><th scope="col">Original</th></tr></thead>
                <tbody>{docs.map((entry) => <tr key={entry.id}>
                  <td><button className="table-link" onClick={() => setDialog({ type: "document", id: entry.id })}>{entry.number || entry.file || "Uploaded proof"}</button><span className="ref">{entry.party}</span></td>
                  <td>{entry.type}</td><td>{entry.aside || entry.confidence}</td><td><FileLink doc={entry} snapshot={snapshot} /></td>
                </tr>)}</tbody>
              </table>
            </div> : <p className="empty">No supporting documents have been uploaded.</p>}
          </section>}
          {view === "Client request" && <section className="panel box stack">
            <h2>{snapshot.approved ? "Approved request" : "Client request draft"}</h2>
            <p>{Object.values(snapshot.items).filter(Boolean).length} saved questions</p>
            <div><button className="button primary" onClick={() => showDraft()}>{snapshot.approved || signed ? "View request" : "Open draft editor"}</button></div>
          </section>}
          {view === "Activity" && <section className="panel box stack">
            {snapshot.activity.length ? [...snapshot.activity].reverse().map((entry, index) =>
              <article key={`${entry.time}-${index}`}><h2>{entry.event}</h2><p>{entry.detail}</p><time dateTime={entry.time}>{new Date(entry.time).toLocaleString("en-MY")}</time></article>)
              : <p>No activity recorded for this month.</p>}
          </section>}
        </div></div>
      </main>
    </div>
    <Chat key={snapshot.selection} snapshot={snapshot} open={open} setOpen={setOpen} run={run} running={running}
      failure={failure} showDetail={setDialog} edits={edits} setEdits={setEdits} useDraft={useDraft} busy={busy} />
    {dialog && <Dialog key={dialog.type + (dialog.id || "")} title={title} onClose={closeDialog} drawer={dialog.type === "draft"}>
      {banner}
      {row && <Transaction row={row} snapshot={snapshot} busy={busy} openDocument={(id) => setDialog({ type: "document", id })}
        change={(decision, note) => change("decision", { id: row.id, decision, note }, { then: closeDialog, success: "Review decision saved." })} />}
      {doc && <>
        <p>{doc.type} · {doc.date || "Date unverified"}</p>
        <p>{doc.party || "Party unverified"}{doc.amount > 0 && ` · ${money.format(doc.amount)}`}</p>
        <p>{doc.aside || doc.confidence}{doc.type === "Payment voucher" && (doc.signed ? " · Approval signature present" : " · Approval signature missing")}</p>
        <div className="actions">
          <FileLink doc={doc} snapshot={snapshot} />
          {doc.fileId && !signed && <button className="button" onClick={() => setDialog({ type: "proof", replaceId: doc.id })}>Upload corrected proof</button>}
        </div>
      </>}
      {dialog.type === "privacy" && <p className="detail-copy">{dialog.historical
        ? "This preview shows what Kino used when it answered with the earlier evidence."
        : "Kino masks account numbers and personal names in questions and evidence sent to the model. Originals stay in this workspace."}</p>}
      {dialog.type === "privacy" && (privacy
        ? privacy.local ? <p>Kino answered this question locally. No model request was made.</p>
          : <pre tabIndex={0}>{typeof privacy === "string" ? privacy : JSON.stringify(privacy, null, 2)}</pre>
        : <p>No assistant request has been recorded for this workspace.</p>)}
      {["statement", "proof"].includes(dialog.type) && <Upload kind={dialog.type} hasStatement={rows.length > 0}
        busy={busy} submit={(data, confirmed) => upload(dialog.type, data, confirmed, dialog.replaceId)} />}
      {dialog.type === "sample" && <>
        <p>Loading the November sample replaces this month’s transactions, documents and review work.</p>
        <div><button className="button primary" disabled={busy} onClick={() => sample(true)}>Load sample</button></div>
      </>}
      {dialog.type === "draft" && <DraftEditor snapshot={snapshot} items={draft} baseline={draftBaseline}
        setItems={setDraft} action={draftAction} merge={mergeDraft} busy={busy} />}
      {dialog.type === "sign" && <>
        <p>All exceptions have a recorded decision. Sign-off locks this month’s review and client request.</p>
        <div><button className="button primary" disabled={busy} onClick={() => change("sign", { version: snapshot.version }, {
          then: closeDialog, success: "Month signed off.",
        })}>Confirm sign-off</button></div>
      </>}
    </Dialog>}
  </>;
}
