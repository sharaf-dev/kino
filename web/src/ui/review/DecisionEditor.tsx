"use client";

import { useState } from "react";
import type { AllocationInput, DecisionAction, DecisionEditorProps, LineReceipt, ReviewResult } from "../../review/contract";
import styles from "./DecisionEditor.module.css";

const decisionLabels = { resolve: "Resolve", dismiss: "Dismiss", assume: "Record assumption" } as const;

export function DecisionEditor(props: DecisionEditorProps) {
  return <Editor key={props.detail.row.id + ":" + props.detail.revision} {...props} />;
}

function Editor({ scope, detail, canEdit, commands, onChange }: DecisionEditorProps) {
  const { row } = detail;
  const [category, setCategory] = useState(row.category);
  const [note, setNote] = useState(row.note ?? row.decision?.note ?? "");
  const [amounts, setAmounts] = useState<Record<string, string>>(() => Object.fromEntries(
    detail.linked.map(link => [link.fileVersionId, (link.amountSen / 100).toFixed(2)]),
  ));
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const files = new Map([...detail.candidates, ...detail.linked].map(item => [item.fileVersionId, item.file]));
  const expectedRevision = detail.revision;
  const request = () => ({ scope, lineId: row.id, idempotencyKey: crypto.randomUUID() });

  async function save(command: () => Promise<ReviewResult<LineReceipt>>) {
    if (busy || !canEdit) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await command();
      if (result.ok) onChange(result.data);
      else setMessage("message" in result.error ? result.error.message : "Sign in again to save.");
    } catch {
      setMessage("Could not save the change. Reopen Review to check the latest record.");
    } finally {
      setBusy(false);
    }
  }

  function saveDecision(decision?: DecisionAction) {
    if (decision && !note.trim() && (decision !== "resolve" || !detail.linked.length)) {
      setMessage("Add a note explaining this decision.");
      return;
    }
    void save(() => commands.updateLine({ ...request(), input: { expectedRevision, note, category, decision } }));
  }

  function saveLinks(mode: "auto" | "manual") {
    const allocations: AllocationInput[] = [];
    if (mode === "manual") {
      for (const [fileVersionId, text] of Object.entries(amounts)) {
        if (!text.trim()) continue;
        const amountSen = Math.round(Number(text) * 100);
        if (!/^\d+(?:\.\d{1,2})?$/.test(text) || !Number.isSafeInteger(amountSen) || amountSen < 1) {
          setMessage("Enter a positive RM amount with up to two decimal places, or clear it to unlink.");
          return;
        }
        allocations.push({ fileVersionId, amountSen });
      }
    }
    void save(() => commands.updateLinks({ ...request(), input: { expectedRevision, mode, allocations } }));
  }

  if (!canEdit) return <section className={styles.editor}><h3>Accountant review</h3>
    <p>{row.category}{row.decision ? " · " + decisionLabels[row.decision.action] : ""}</p>
    {note && <p>{note}</p>}</section>;

  return <section className={styles.editor}>
    <h3>Accountant review</h3>
    <fieldset disabled={busy}>
      <label>Accounting category<select value={category} onChange={e => setCategory(e.target.value as typeof category)}>
        {detail.categoryChoices.map(value => <option key={value}>{value}</option>)}
      </select></label>
      <label>Review note<textarea rows={3} value={note} onChange={e => setNote(e.target.value)} /></label>
      <div className={styles.actions}>
        <button type="button" onClick={() => saveDecision()}>Save note and category</button>
        {Object.entries(decisionLabels).map(([decision, label]) =>
          <button type="button" key={decision} onClick={() => saveDecision(decision as DecisionAction)}>{label}</button>)}
      </div>
    </fieldset>
    {(files.size > 0 || detail.linkMode === "manual") && <fieldset disabled={busy}>
      <legend>Proof allocations</legend>
      <p>Enter the amount covered by each file. Clear an amount to unlink it.</p>
      {Array.from(files, ([id, file]) => <label key={id}>{file.filename} (RM)
        <input inputMode="decimal" value={amounts[id] ?? ""} onChange={e => setAmounts({ ...amounts, [id]: e.target.value })} />
      </label>)}
      <div className={styles.actions}>
        <button type="button" onClick={() => saveLinks("manual")}>Save proof links</button>
        {detail.linkMode === "manual" && <button type="button" onClick={() => saveLinks("auto")}>Use automatic matching</button>}
      </div>
    </fieldset>}
    {message && <p role="alert">{message}</p>}
  </section>;
}
