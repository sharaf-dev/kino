import { chatGreetingPrefix } from "../assistant/guidance.js";
import { workspaceRunLeaseMs } from "../assistant/models.js";
import { check } from "../../design-reference/data.js";
import {
  activity, changes, currentSnapshot, database, fingerprint, prepare, recordScope, scopeSql, scopedWorkspace,
  selectedArgs, selectedSql, requireInput, snapshot, stale, updateWorkspace, uuid, validId, validText, WorkspaceError,
} from "./store.js";

const runSql = `${scopeSql} AND revision = ? AND request_id = ?`;
const leaseSql = `${runSql} AND status = 'pending' AND lease = ? AND expires_at > ?`;
const runArgs = (record, requestId) => [...recordScope(record), record.revision, requestId];
const getRun = (db, record, requestId) => prepare(db,
  `SELECT fingerprint, status FROM runs WHERE ${runSql}`, runArgs(record, requestId)).first();

function validateRun(command) {
  const { mode, requestId, question } = command ?? {};
  requireInput(validId(requestId) && (
    (mode === "review" && requestId === "review" && question === undefined) ||
    (mode === "chat" && requestId !== "review" && validText(question, 2000) && question.trim())
  ), "Use a valid review request or enter a question of up to 2,000 characters.");
  return { mode, requestId, question: question?.trim() };
}

async function acquireRun(db, record, requestId, hash, lease, expiresAt) {
  const now = Date.now();
  const result = await prepare(db, `INSERT INTO runs
    (user_id, company_id, period, revision, request_id, fingerprint, selection, lease, expires_at, status)
    SELECT user_id, company_id, period, revision, ?, ?, ?, ?, ?, 'pending'
    FROM workspaces WHERE ${scopeSql} AND revision = ? AND ${selectedSql}
      AND NOT EXISTS (SELECT 1 FROM runs WHERE ${scopeSql} AND revision = ? AND selection = ?
        AND status = 'pending' AND expires_at > ?)
    ON CONFLICT (user_id, company_id, period, revision, request_id) DO UPDATE SET
      selection = excluded.selection, lease = excluded.lease, expires_at = excluded.expires_at
    WHERE runs.status = 'pending' AND runs.fingerprint = excluded.fingerprint`,
  [requestId, hash, record.token, lease, expiresAt, ...recordScope(record), record.revision, ...selectedArgs(record),
    ...recordScope(record), record.revision, record.token, now]).run();
  return Boolean(changes(result));
}

function verifyExisting(existing, hash) {
  if (existing && existing.fingerprint !== hash) stale("This request id was already used for a different question.");
  return existing?.status === "completed";
}

function extendProposal(data, draftItems, rows) {
  const open = new Set(rows.filter(row => row.open).map(row => row.id));
  const proposal = new Map(data.proposal.map(item => [item.id, item]));
  for (const item of draftItems ?? []) {
    if (!item || !open.has(item.id) || !validText(item.text) || !item.text.trim() ||
      proposal.get(item.id)?.edited || proposal.get(item.id)?.removed) continue;
    proposal.set(item.id, { id: item.id, text: item.text.trim() });
  }
  data.proposal = [...proposal.values()];
}

function recordAnswer(data, command, result) {
  const answer = result?.answer;
  const body = command.mode === "chat" && typeof answer === "string" && answer.startsWith(chatGreetingPrefix)
    ? answer.slice(chatGreetingPrefix.length) : answer;
  if (!validText(body) || !answer.trim()) {
    throw new WorkspaceError(502, "The assistant returned an incomplete answer. Try again.");
  }
  const rows = check(data);
  const verifyReferences = (ids, entries) => {
    const allowed = new Set(entries.map(entry => entry.id));
    return Array.isArray(ids) ? [...new Set(ids.filter(id => allowed.has(id)))] : [];
  };
  if (command.mode === "chat") {
    data.messages.push({ id: uuid(), role: "user", content: command.question, mode: command.mode });
  }
  data.messages.push({
    id: uuid(),
    role: "assistant",
    content: answer,
    mode: command.mode,
    transactionIds: verifyReferences(result.transactionIds, rows),
    documentIds: verifyReferences(result.documentIds, data.docs),
    privacy: result.privacy,
  });
  if (!data.approved && !data.signed && Array.isArray(result.draftItems)) extendProposal(data, result.draftItems, rows);
  if (command.mode === "review") activity(data, "Assistant review completed", "Reviewed the current evidence.");
}

async function saveRun(db, userId, command, input, result, lease) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const record = await scopedWorkspace(db, userId, command);
    const now = Date.now();
    const args = [...runArgs(record, input.requestId), lease, now];
    if (!(await prepare(db, `SELECT 1 FROM runs WHERE ${leaseSql}`, args).first())) stale("This assistant run expired or was replaced. Retry the question.");
    recordAnswer(record.data, input, result);
    const results = await db.batch([
      ...updateWorkspace(db, record, record.revision, { guard: `AND EXISTS (SELECT 1 FROM runs WHERE ${leaseSql})`, args, generation: lease }),
      prepare(db, `UPDATE runs SET status = 'completed' WHERE ${leaseSql} AND ${selectedSql}
        AND EXISTS (SELECT 1 FROM workspaces WHERE ${scopeSql} AND revision = ? AND state_generation = ?)`,
      [...args, ...selectedArgs(record), ...recordScope(record), record.revision, lease]),
    ]);
    if (changes(results[0]) && changes(results.at(-1))) return currentSnapshot(db, userId);
  }
  stale();
}

async function produceWithTimeout(produce, scoped, expiresAt) {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      reject(new WorkspaceError(504, "The assistant took too long to respond. Retry the same question."));
      controller.abort();
    }, Math.max(0, expiresAt - Date.now()));
  });
  try {
    return await Promise.race([timeout, produce(scoped, controller.signal)]);
  } finally {
    clearTimeout(timer);
  }
}

export async function runInWorkspace(env, userId, command, produce) {
  const db = database(env, userId);
  const input = validateRun(command);
  const record = await scopedWorkspace(db, userId, command);
  const hash = await fingerprint([input.mode, input.question]);
  if (verifyExisting(await getRun(db, record, input.requestId), hash)) {
    return snapshot(db, await scopedWorkspace(db, userId, command));
  }
  const lease = uuid();
  const expiresAt = Date.now() + workspaceRunLeaseMs(env.NVIDIA_MODEL);
  if (!(await acquireRun(db, record, input.requestId, hash, lease, expiresAt))) {
    const current = await scopedWorkspace(db, userId, command);
    if (verifyExisting(await getRun(db, current, input.requestId), hash)) return snapshot(db, current);
    stale("An assistant run is already in progress for this workspace.");
  }

  try {
    const current = await scopedWorkspace(db, userId, command);
    const result = await produceWithTimeout(produce, await snapshot(db, current), expiresAt);
    return await saveRun(db, userId, command, input, result, lease);
  } catch (error) {
    try {
      await prepare(db, `DELETE FROM runs WHERE ${runSql} AND lease = ? AND status = 'pending'`,
        [...runArgs(record, input.requestId), lease]).run();
    } catch {
      // A stranded lease expires automatically.
    }
    throw error;
  }
}
