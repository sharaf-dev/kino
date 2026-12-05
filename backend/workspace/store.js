import { check } from "../../design-reference/data.js";
import { sampleDocuments } from "./sample-archive.js";

const profiles = [
  ["primary", "Seng Hin Trading Sdn Bhd", "Mr Tan"],
  ["meranti", "Meranti Services Sdn Bhd", "Ms Lim"],
  ["bayu", "Bayu Retail Sdn Bhd", "Ms Lee"],
];

export const samplePeriod = "2026-11";
export const sampleCompany = "primary";
const stateChunkBytes = 768 * 1024;
export const uuid = () => crypto.randomUUID();
export const emptyState = () => ({
  rows: [], docs: [], items: {}, proposal: [], messages: [], earlierMessages: [], activity: [],
  approved: false, signed: false,
});

export class WorkspaceError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function requireInput(condition, message = "Check the information you submitted.") {
  if (!condition) throw new WorkspaceError(400, message);
}

export function stale(message = "This workspace changed. Refresh and try again.") {
  throw new WorkspaceError(409, message);
}

export function database(env, userId) {
  if (!userId) throw new WorkspaceError(401, "Sign in to open Kino.");
  if (env.KINO_ACCOUNTANT_USER_ID && env.KINO_ACCOUNTANT_USER_ID !== userId) {
    throw new WorkspaceError(403, "This workspace is restricted to the designated accountant.");
  }
  if (!env.DB) throw new WorkspaceError(503, "Workspace storage is unavailable.");
  return env.DB;
}

export const validId = value => typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
export const validPeriod = value => typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
export const validVersion = value => Number.isSafeInteger(value) && value >= 0;
export const validText = (value, limit = 4000) => typeof value === "string" && value.length <= limit;

export async function digest(bytes) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

export const fingerprint = value => digest(new TextEncoder().encode(JSON.stringify(value)));
export const prepare = (db, sql, args) => db.prepare(sql).bind(...args);
export const changes = result => result.meta.changes;

export async function initialize(db, userId) {
  if (await prepare(db, "SELECT 1 FROM selections WHERE user_id = ?", [userId]).first()) return;
  await db.batch([
    ...profiles.map(profile => prepare(db, "INSERT OR IGNORE INTO companies (user_id, id, name, contact) VALUES (?, ?, ?, ?)", [userId, ...profile])),
    ensureWorkspace(db, userId, sampleCompany, samplePeriod),
    prepare(db, "INSERT OR IGNORE INTO selections (user_id, company_id, period, token) VALUES (?, ?, ?, ?)",
      [userId, sampleCompany, samplePeriod, uuid()]),
  ]);
}

export function ensureWorkspace(db, userId, companyId, period) {
  return prepare(db, `INSERT OR IGNORE INTO workspaces (user_id, company_id, period, revision, state)
    SELECT user_id, id, ?, ?, ? FROM companies WHERE user_id = ? AND id = ?`,
  [period, uuid(), JSON.stringify(emptyState()), userId, companyId]);
}

export async function activeWorkspace(db, userId) {
  const { results } = await prepare(db, `SELECT w.user_id, w.company_id, w.period, w.revision, w.version, s.token,
      CASE WHEN w.state_generation IS NULL THEN w.state ELSE c.content END AS content
    FROM selections s JOIN workspaces w USING (user_id, company_id, period)
    LEFT JOIN workspace_state_chunks c ON c.user_id = w.user_id AND c.company_id = w.company_id
      AND c.period = w.period AND c.generation = w.state_generation
    WHERE s.user_id = ? ORDER BY c.ordinal`, [userId]).all();
  const [record] = results;
  if (!record) throw new WorkspaceError(404, "The selected workspace is unavailable.");
  const { content, ...scope } = record;
  return { ...scope, data: JSON.parse(results.length === 1 ? content : results.map(row => row.content).join("")) };
}

export async function scopedWorkspace(db, userId, command, { checkRevision = true } = {}) {
  requireInput(command && validId(command.companyId) && validPeriod(command.period) && validId(command.selection) && validId(command.revision));
  const record = await activeWorkspace(db, userId);
  if (record.company_id !== command.companyId || record.period !== command.period || record.token !== command.selection
    || (checkRevision && record.revision !== command.revision)) stale();
  return record;
}

export async function snapshot(db, record) {
  const { results: companies } = await prepare(db, `SELECT id, name, contact, email, phone FROM companies
    WHERE user_id = ? ORDER BY CASE id WHEN 'primary' THEN 0 WHEN 'meranti' THEN 1 WHEN 'bayu' THEN 2 ELSE 3 END, name`,
  [record.user_id]).all();
  const { data } = record;
  const docs = await sampleDocuments(data);
  return {
    companies,
    company: companies.find(company => company.id === record.company_id),
    period: record.period,
    revision: record.revision,
    selection: record.token,
    version: record.version,
    rows: check({ ...data, docs }),
    docs,
    items: data.items,
    proposal: data.proposal,
    messages: data.messages,
    earlierMessages: data.earlierMessages ?? [],
    activity: data.activity,
    approved: data.approved,
    signed: data.signed,
    statementFileId: data.statementFileId,
    opening: data.opening,
    closing: data.closing,
    source: data.source,
  };
}

export const recordScope = record => [record.user_id, record.company_id, record.period];
export const scopeSql = "user_id = ? AND company_id = ? AND period = ?";
export const selectedSql = `EXISTS (SELECT 1 FROM selections WHERE ${scopeSql} AND token = ?)`;
export const selectedArgs = record => [...recordScope(record), record.token];
export const currentSql = `${scopeSql} AND revision = ? AND version = ? AND ${selectedSql}`;
export const currentArgs = record => [...recordScope(record), record.revision, record.version, ...selectedArgs(record)];
export const activity = (data, event, detail) => data.activity.push({ time: new Date().toISOString(), event, detail });

function encodeState(data) {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  const chunks = [];
  for (let start = 0; start < bytes.length;) {
    let end = Math.min(start + stateChunkBytes, bytes.length);
    while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--;
    chunks.push(decoder.decode(bytes.subarray(start, end)));
    start = end;
  }
  return chunks;
}

export function updateWorkspace(db, record, revision = record.revision, { guard = "", args = [], generation = uuid() } = {}) {
  const scope = recordScope(record);
  return [
    prepare(db, `UPDATE workspaces SET state = '{}', state_generation = ?, revision = ?, version = version + 1
      WHERE ${currentSql} ${guard}`, [generation, revision, ...currentArgs(record), ...args]),
    ...encodeState(record.data).map((content, ordinal) => prepare(db,
      `INSERT INTO workspace_state_chunks (user_id, company_id, period, generation, ordinal, content)
        SELECT user_id, company_id, period, state_generation, ?, ? FROM workspaces
        WHERE ${scopeSql} AND state_generation = ?`,
    [ordinal, content, ...scope, generation])),
    prepare(db, `DELETE FROM workspace_state_chunks WHERE ${scopeSql} AND generation <> ?
      AND EXISTS (SELECT 1 FROM workspaces WHERE ${scopeSql} AND state_generation = ?)`,
    [...scope, generation, ...scope, generation]),
  ];
}

export async function currentSnapshot(db, userId) {
  return snapshot(db, await activeWorkspace(db, userId));
}

function archiveMessages(data) {
  data.earlierMessages ??= [];
  for (const { id, role, mode, content, privacy } of data.messages) {
    data.earlierMessages.push({ id, role, mode, content, privacy });
  }
  data.messages = [];
}

export function invalidateEvidence(data) {
  const open = new Set(check(data).filter(row => row.open).map(row => row.id));
  data.proposal = data.proposal.filter(item => (item.edited || item.removed) && open.has(item.id));
  archiveMessages(data);
}

export function resetStatement(data) {
  archiveMessages(data);
  Object.assign(data, { items: {}, proposal: [], approved: false });
}
