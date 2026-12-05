import { check, sampleData } from "../design-reference/data.js";
import {
  activeWorkspace, activity, changes, currentSnapshot, database, ensureWorkspace, initialize,
  invalidateEvidence, prepare, requireInput, resetStatement, sampleCompany, samplePeriod,
  scopedWorkspace, stale, updateWorkspace, uuid, validId, validPeriod, validText, validVersion, WorkspaceError,
} from "./workspace/store.js";

export { importFile, readFile } from "./workspace/files.js";
export { runInWorkspace } from "./workspace/runs.js";

export async function readWorkspace(env, userId) {
  const db = database(env, userId);
  await initialize(db, userId);
  return currentSnapshot(db, userId);
}

async function selectWorkspace(db, userId, command) {
  const { companyId, period, selection } = command;
  requireInput(validId(companyId) && validPeriod(period) && validId(selection), "Choose a valid company and review month.");
  if ((await activeWorkspace(db, userId)).token !== selection) stale();
  if (!(await prepare(db, "SELECT 1 FROM companies WHERE user_id = ? AND id = ?", [userId, companyId]).first())) {
    throw new WorkspaceError(404, "This company is unavailable.");
  }
  const [, result] = await db.batch([
    ensureWorkspace(db, userId, companyId, period),
    prepare(db, `UPDATE selections SET company_id = ?, period = ?, token = ? WHERE user_id = ? AND token = ?`,
      [companyId, period, uuid(), userId, selection]),
  ]);
  if (!changes(result)) stale();
  return currentSnapshot(db, userId);
}

function findRow(rows, id) {
  requireInput(validId(id), "Choose a valid transaction.");
  const row = rows.find(row => row.id === id);
  if (!row) throw new WorkspaceError(404, "This transaction is unavailable.");
  return row;
}

function recordDecision(data, command) {
  const row = findRow(data.rows, command.id);
  const labels = { assumed: "Assumption recorded", dismissed: "Exception dismissed", resolved: "Exception resolved" };
  requireInput(typeof command.decision === "string" && Object.hasOwn(labels, command.decision) && validText(command.note ?? ""),
    "Choose a valid decision and note.");
  const note = (command.note ?? "").trim();
  const checked = findRow(check(data), row.id);
  requireInput(note || (command.decision === "resolved" && !checked.needs), "Enter a note explaining this review decision.");
  Object.assign(row, { decision: command.decision, note });
  activity(data, labels[command.decision], `${row.party} · ${note || "Evidence reviewed."}`);
}

function editProposal(data, command) {
  requireInput(validId(command.id) && validText(command.text ?? "") && typeof command.removed === "boolean",
    "Choose a proposal question and supply its text or remove it.");
  const item = data.proposal.find(item => item.id === command.id);
  if (!item) throw new WorkspaceError(404, "This proposal item is unavailable.");
  const text = (command.text ?? item.text).trim();
  requireInput(text || command.removed, "Enter a question or remove it.");
  Object.assign(item, { text, edited: true, removed: command.removed });
}

function readItems(items, rows) {
  requireInput(Array.isArray(items) && items.length <= rows.length, "Supply draft items for transactions in this month.");
  const validated = new Map();
  const ids = new Set(rows.map(row => row.id));
  for (const item of items) {
    requireInput(item && validId(item.id) && validText(item.text) && (!item.text || item.text.trim()) &&
      !validated.has(item.id), "Enter a valid question for each transaction.");
    if (!ids.has(item.id)) throw new WorkspaceError(404, "A draft transaction is unavailable.");
    validated.set(item.id, item.text.trim());
  }
  return validated;
}

function applyDraft(data, command) {
  const items = readItems(command.items, data.rows);
  requireInput([...items.values()].every(Boolean), "Enter each question or remove it from the proposal.");
  requireInput(Array.isArray(command.removedIds) && command.removedIds.length <= data.rows.length && command.removedIds.every(validId),
    "Supply valid draft removals.");
  for (const id of command.removedIds) items.set(id, "");
  const proposal = new Map(data.proposal.map(item => [item.id, item]));
  const open = new Set(check(data).filter(row => row.open).map(row => row.id));
  let added = 0;
  for (const [id, text] of items) {
    if (!proposal.has(id) || !open.has(id)) throw new WorkspaceError(404, "A proposal transaction is unavailable.");
    if (Object.hasOwn(data.items, id)) continue;
    const item = proposal.get(id);
    data.items[id] = item.removed ? "" : text;
    if (!text) Object.assign(item, { edited: true, removed: true });
    else if (!item.removed && item.text !== text) Object.assign(item, { edited: true, text });
    added++;
  }
  if (added) activity(data, "Assistant draft applied", `Added ${added} proposal item${added === 1 ? "" : "s"} to the client draft.`);
  return added;
}

function loadSample(data, record, confirmed) {
  requireInput(record.company_id === sampleCompany && record.period === samplePeriod,
    "The November sample is available in the Seng Hin Trading workspace for November 2026.");
  if ((data.rows.length || data.docs.length || data.statementFileId) && confirmed !== true) {
    stale("Confirm replacing the records already in this workspace.");
  }
  const { rows, docs, opening, closing, source } = sampleData();
  resetStatement(data);
  Object.assign(data, { rows, docs, opening, closing, source, sampleId: uuid() });
  delete data.statementFileId;
  activity(data, "Loaded the November demo", "Imported the reconciled statement and synthetic proof batch.");
}

export async function changeWorkspace(env, userId, command) {
  const db = database(env, userId);
  requireInput(command && typeof command === "object" && typeof command.action === "string");
  if (command.action === "select") return selectWorkspace(db, userId, command);
  const record = await scopedWorkspace(db, userId, command);
  const { data } = record;
  const { action } = command;
  const versionRequired = ["useDraft", "saveDraft", "approve", "sign"].includes(action);
  if (versionRequired || command.version !== undefined) requireInput(validVersion(command.version), "Supply the current workspace version.");
  if (data.signed) stale("This month is signed off and its records are locked.");
  if (data.approved && ["sample", "editProposal", "useDraft", "saveDraft", "approve"].includes(action)) {
    stale("The client request has been approved and its draft is locked.");
  }
  if (action === "useDraft" && !applyDraft(data, command)) return currentSnapshot(db, userId);
  if (command.version !== undefined && record.version !== command.version) stale();

  let revision = record.revision;
  switch (action) {
    case "sample":
      loadSample(data, record, command.confirmed);
      revision = uuid();
      break;
    case "decision":
      recordDecision(data, command);
      invalidateEvidence(data);
      revision = uuid();
      break;
    case "editProposal":
      editProposal(data, command);
      break;
    case "useDraft":
      break;
    case "saveDraft":
      for (const [id, text] of readItems(command.items, data.rows)) data.items[id] = text;
      activity(data, "Client draft saved", "Saved the edited client request.");
      break;
    case "approve":
      requireInput(Object.values(data.items).some(Boolean), "Add a question before approving the client request.");
      data.approved = true;
      activity(data, "Client draft approved", "Approved the client request.");
      break;
    case "sign":
      if (!data.rows.length || check(data).some(row => row.open)) stale("Resolve all open transactions before signing off.");
      data.signed = true;
      activity(data, "Month signed off", "Locked the reviewed records.");
      break;
    default:
      requireInput(false, "Choose a supported workspace action.");
  }
  const [updated] = await db.batch(updateWorkspace(db, record, revision));
  if (!changes(updated)) stale();
  return currentSnapshot(db, userId);
}
