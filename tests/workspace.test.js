import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { changeWorkspace, importFile, readFile, readWorkspace, runInWorkspace } from "../backend/workspace.js";

const accountant = "mei";
const csv = "Date,Description,Reference,Money out,Money in,Balance\n2026-11-03,Hardware Shop,IBG,100,,900\n";
const pdf = "%PDF-1.4\nSynthetic proof\n";

function setup() {
  const sqlite = new DatabaseSync(":memory:");
  const dir = new URL("../drizzle/", import.meta.url);
  for (const name of readdirSync(dir).filter(file => file.endsWith(".sql")).sort()) {
    sqlite.exec(readFileSync(new URL(name, dir), "utf8"));
  }
  const DB = {
    prepare(sql) {
      return {
        bind(...args) {
          assert.ok(args.length <= 100);
          assert.ok(args.every(arg => typeof arg !== "string" || Buffer.byteLength(arg, "utf8") < 2_000_000));
          const statement = sqlite.prepare(sql);
          return {
            first: async () => statement.get(...args) ?? null,
            all: async () => ({ results: statement.all(...args) }),
            execute: () => ({ meta: { changes: statement.run(...args).changes } }),
            run: async () => ({ meta: { changes: statement.run(...args).changes } }),
          };
        },
      };
    },
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map(statement => statement.execute());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
  const objects = new Map();
  const BUCKET = {
    async put(key, value) {
      objects.set(key, value);
    },
    async get(key) {
      return objects.has(key) ? { body: objects.get(key) } : null;
    },
    async delete(key) {
      objects.delete(key);
    },
  };
  return { DB, BUCKET, objects, sqlite, KINO_ACCOUNTANT_USER_ID: accountant };
}

const scope = ({ company, period, revision, selection, version }) => ({ companyId: company.id, period, revision, selection, version });
const change = (env, snapshot, command) => changeWorkspace(env, accountant, { ...scope(snapshot), ...command });
const run = (env, snapshot, command, produce) => runInWorkspace(env, accountant, { ...scope(snapshot), ...command }, produce);
const read = env => readWorkspace(env, accountant);
const reject = (promise, status) => assert.rejects(promise, error => error.status === status);
const result = (draftItems = [], references = {}) => ({ answer: "Check the listed records.", transactionIds: [], documentIds: [], draftItems, privacy: { local: true }, ...references });
const pending = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
function upload(env, snapshot, { kind = "statement", name = kind === "statement" ? "CIMB.csv" : "proof.pdf", content = kind === "statement" ? csv : pdf, type = kind === "statement" ? "text/csv" : "application/pdf", requestId = "upload-1", ...extra } = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries({ ...scope(snapshot), kind, requestId, ...extra })) data.set(key, String(value));
  data.set("file", new Blob([content], { type }), name);
  return importFile(env, accountant, data);
}

test("November sample is scoped and gives the first Soon Lee payment its supplier invoice", async () => {
  const env = setup();
  await reject(readWorkspace(env, "other"), 403);
  const initial = await read(env);
  assert.deepEqual(initial.companies.map(company => company.id), ["primary", "meranti", "bayu"]);
  assert.equal(initial.rows.length, 0);
  const sample = await change(env, initial, { action: "sample" });
  assert.equal(sample.rows.length, 38);
  assert.equal(sample.docs.length, 48);
  assert.equal(sample.rows.filter(row => row.open).length, 5);
  const [first, second] = sample.rows.filter(row => row.party === "Soon Lee Industrial");
  assert.equal(first.documents[0].type, "Supplier invoice");
  assert.equal(first.documents[0].date, "2026-11-17");
  assert.deepEqual(second.documents, []);
  await reject(change(env, sample, { action: "sample" }), 409);
  const other = await change(env, sample, { action: "select", companyId: "meranti" });
  assert.equal(other.rows.length, 0);
  await reject(change(env, other, { action: "sample" }), 400);
  const returned = await change(env, other, { action: "select", companyId: "primary" });
  assert.equal(returned.rows.length, 38);
  assert.notEqual(returned.selection, sample.selection);
  await reject(change(env, sample, { action: "decision", id: first.id, decision: "assumed", note: "Separate." }), 409);
});

test("the sample supplier invoice is served from a scoped original while its proof is current", async () => {
  const env = setup();
  const sample = await change(env, await read(env), { action: "sample" });
  const invoice = sample.rows.find(row => row.id === "t1").documents[0];
  const query = new URLSearchParams({ companyId: "primary", period: "2026-11" });
  assert.ok(invoice.fileId);
  assert.equal(env.objects.size, 0);
  await reject(readFile(env, "other", invoice.fileId, query), 403);
  const response = await readFile(env, accountant, invoice.fileId, query);
  assert.equal(response.headers.get("content-type"), "application/pdf");
  assert.match(response.headers.get("content-disposition"), /^inline;.*DOC-119\.pdf/);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  const original = new Uint8Array(await response.arrayBuffer());
  assert.equal(createHash("sha256").update(original).digest("hex"),
    "e050edb8b0960129948bc5785719b9e9acb57f177267072b45b09124bde058dd");
  assert.equal(env.objects.size, 1);

  const other = await change(env, sample, { action: "select", companyId: "meranti" });
  await reject(readFile(env, accountant, invoice.fileId, query), 404);
  const returned = await change(env, other, { action: "select", companyId: "primary" });
  const replaced = await upload(env, returned, { requestId: "statement", confirmed: true });
  const retained = replaced.docs.find(doc => doc.id === invoice.id);
  assert.equal(retained.fileId, invoice.fileId);
  const again = await readFile(env, accountant, retained.fileId, query);
  assert.deepEqual(new Uint8Array(await again.arrayBuffer()), original);
  const reloaded = await change(env, replaced, { action: "sample", confirmed: true });
  const reloadedInvoice = reloaded.docs.find(doc => doc.id === invoice.id);
  assert.notEqual(reloadedInvoice.fileId, invoice.fileId);
  await reject(readFile(env, accountant, invoice.fileId, query), 404);
  await upload(env, reloaded, { kind: "proof", replaceId: invoice.id, requestId: "replace-proof" });
  await reject(readFile(env, accountant, reloadedInvoice.fileId, query), 404);
});

test("a previously persisted November sample can open its invoice", async () => {
  const env = setup();
  await read(env);
  const record = env.sqlite.prepare("SELECT state FROM workspaces WHERE company_id = 'primary'").get();
  const prior = JSON.parse(record.state);
  prior.docs.push({ id: "d19", file: "DOC-119.pdf", type: "Supplier invoice" });
  prior.activity.push({ event: "Loaded the November demo" });
  env.sqlite.prepare("UPDATE workspaces SET state = ? WHERE company_id = 'primary'").run(JSON.stringify(prior));
  const snapshot = await read(env);
  const query = new URLSearchParams({ companyId: "primary", period: "2026-11" });
  assert.equal((await readFile(env, accountant, snapshot.docs[0].fileId, query)).status, 200);
});

test("imports retain scoped originals and replay an identical request after publication", async () => {
  const env = setup();
  const initial = await read(env);
  const proof = await upload(env, initial, { kind: "proof" });
  assert.equal(proof.rows.length, 0);
  assert.equal(proof.docs[0].confidence, "Needs attention");
  const query = new URLSearchParams({ companyId: "primary", period: "2026-11" });
  const originalProof = await readFile(env, accountant, proof.docs[0].fileId, query);
  assert.match(originalProof.headers.get("content-disposition"), /^inline;/);
  assert.equal(await originalProof.text(), pdf);
  await reject(readFile(env, accountant, proof.docs[0].fileId, new URLSearchParams({ companyId: "meranti", period: "2026-11" })), 404);
  assert.equal((await upload(env, initial, { kind: "proof" })).docs.length, 1);
  assert.equal(env.objects.size, 1);
  await reject(upload(env, initial, { kind: "proof", content: pdf + "changed" }), 409);
  const statement = await upload(env, proof, { requestId: "statement" });
  assert.equal(statement.rows[0].amount, -100);
  assert.equal(statement.docs[0].fileId, proof.docs[0].fileId);
  assert.ok(statement.statementFileId);
  const originalStatement = await readFile(env, accountant, statement.statementFileId, query);
  assert.match(originalStatement.headers.get("content-disposition"), /^attachment;/);
  assert.equal(await originalStatement.text(), csv);
  await reject(upload(env, statement, { requestId: "replacement" }), 409);
  await reject(upload(env, statement, { requestId: "invalid", content: csv + "2026-11-04,Fee,x,1,,900\n", confirmed: true }), 400);
  assert.equal(env.objects.size, 2);
});

test("a staged original is cleaned up when evidence changes before publication", async () => {
  const env = setup();
  const initial = await read(env);
  const started = pending();
  const release = pending();
  const put = env.BUCKET.put;
  env.BUCKET.put = async (...args) => { await put(...args); started.resolve(); await release.promise; };
  const attempt = reject(upload(env, initial, { kind: "proof" }), 409);
  await started.promise;
  const sample = await change(env, initial, { action: "sample" });
  release.resolve();
  await attempt;
  assert.equal((await read(env)).revision, sample.revision);
  assert.equal(env.objects.size, 0);
});

test("draft application preserves saved edits and removals and records activity once", async () => {
  const env = setup();
  const sample = await change(env, await read(env), { action: "sample" });
  const [first, second, third] = sample.rows.filter(row => row.open);
  const draftItems = [first, second, third].map(row => ({ id: row.id, text: "Please send proof." }));
  const proposal = await run(env, sample, { mode: "review", requestId: "review" }, () => result(draftItems));
  const draft = await change(env, proposal, { action: "saveDraft", items: [{ id: first.id, text: "Accountant edit" }, { id: second.id, text: "" }] });
  const edited = await change(env, draft, { action: "editProposal", id: third.id, text: "Please send a signed copy.", removed: false });
  const command = { action: "useDraft", items: edited.proposal, removedIds: [] };
  const applied = await change(env, edited, command);
  assert.deepEqual(applied.items, { [first.id]: "Accountant edit", [second.id]: "", [third.id]: "Please send a signed copy." });
  assert.equal((await change(env, edited, command)).activity.length, applied.activity.length);
  const approved = await change(env, applied, { action: "approve" });
  await reject(change(env, approved, { action: "saveDraft", items: [] }), 409);
  await reject(change(env, approved, { action: "sign" }), 409);
});

test("assistant runs reject concurrent work, replay successes and retry failures", async () => {
  const env = setup();
  const initial = await read(env);
  const command = { mode: "chat", question: "Please summarize my month", requestId: "q1" };
  const started = pending();
  const release = pending();
  const running = run(env, initial, command, async () => { started.resolve(); await release.promise; return result(); });
  await started.promise;
  await reject(run(env, initial, command, () => assert.fail("duplicate ran")), 409);
  release.resolve();
  const finished = await running;
  assert.equal(finished.messages.length, 2);
  assert.equal((await run(env, initial, command, () => assert.fail("replay ran"))).messages.length, 2);
  await reject(run(env, initial, { ...command, question: "A different question" }, () => assert.fail("id was reused")), 409);
  const retry = { ...command, requestId: "q2" };
  await reject(run(env, finished, retry, () => { throw Object.assign(new Error("Try again."), { status: 503 }); }), 503);
  assert.equal((await run(env, finished, retry, () => result())).messages.length, 4);
});

test("a result after switching away and back cannot commit or show foreign references", async () => {
  const env = setup();
  const initial = await read(env);
  const started = pending();
  const release = pending();
  const command = { mode: "chat", requestId: "stale", question: "What happened?" };
  const attempt = reject(run(env, initial, command, async () => { started.resolve(); await release.promise; return result(); }), 409);
  await started.promise;
  const other = await change(env, initial, { action: "select", companyId: "bayu" });
  const returned = await change(env, other, { action: "select", companyId: "primary" });
  release.resolve();
  await attempt;
  assert.deepEqual((await read(env)).messages, []);
  const retried = await run(env, returned, command, () => result([], { transactionIds: ["unknown"], documentIds: ["unknown"] }));
  assert.deepEqual(retried.messages.at(-1).transactionIds, []);
  assert.deepEqual(retried.messages.at(-1).documentIds, []);
});

test("CIMB imports reject non-currency input without storing an original", async () => {
  const env = setup();
  const initial = await read(env);
  await reject(upload(env, initial, { content: csv.replace(",100,,", ",0x64,,") }), 400);
  await reject(upload(env, initial, { content: csv.replace(",100,,", ",100.001,,") }), 400);
  assert.deepEqual((await read(env)).rows, []);
  assert.equal(env.objects.size, 0);
});

test("proof replacement invalidates decisions with changed evidence and retains the prior original", async () => {
  const env = setup();
  const statement = await upload(env, await read(env), { requestId: "statement" });
  const metadata = { type: "Supplier invoice", date: "2026-11-03", number: "PX-123", party: "Hardware Shop", amount: 75, signed: true };
  const partial = await upload(env, statement, { kind: "proof", metadata: JSON.stringify(metadata) });
  assert.equal(partial.rows[0].status, "partial");
  const decision = await change(env, partial, { action: "decision", id: partial.rows[0].id, decision: "resolved", note: "Verified against the partial invoice." });
  const drafted = await run(env, decision, { mode: "review", requestId: "review" }, () => result());
  const replaced = await upload(env, drafted, { kind: "proof", replaceId: partial.docs[0].id, requestId: "replacement", metadata: JSON.stringify({ ...metadata, amount: 95 }) });
  assert.equal(replaced.docs.length, 1);
  assert.notEqual(replaced.docs[0].id, partial.docs[0].id);
  assert.equal(replaced.rows[0].open, true);
  assert.deepEqual(replaced.messages, []);
  assert.deepEqual(replaced.earlierMessages, drafted.messages.map(({ id, role, mode, content, privacy }) =>
    ({ id, role, mode, content, privacy })));
  const query = new URLSearchParams({ companyId: "primary", period: "2026-11" });
  assert.equal(await (await readFile(env, accountant, partial.docs[0].fileId, query)).text(), pdf);
});

test("evidence revisions preserve a scoped, read-only transcript and start fresh conversations", async () => {
  const env = setup();
  const first = await upload(env, await read(env), { requestId: "first" });
  const { id } = first.rows[0];
  const proof = await upload(env, first, { kind: "proof" });
  const privacy = { local: false, provider: "NVIDIA NIM", model: "example-model", requests: [
    { messages: [{ role: "user", content: "Masked input" }] },
  ] };
  const chat = { mode: "chat", requestId: "question", question: "Ask about the original records." };
  const original = await run(env, proof, chat, () => result([{ id, text: "Please provide proof." }], {
    transactionIds: [id], documentIds: [proof.docs[0].id], privacy,
  }));
  assert.deepEqual(original.messages.at(-1).transactionIds, [id]);
  assert.deepEqual(original.messages.at(-1).documentIds, [proof.docs[0].id]);
  assert.deepEqual((await read(env)).messages, original.messages);
  assert.deepEqual((await read(env)).earlierMessages, []);

  const replace = { requestId: "second", confirmed: true, content: csv.replace("Hardware Shop", "Replacement Shop") };
  const replaced = await upload(env, original, replace);
  const earlier = original.messages.map(({ transactionIds, documentIds, ...message }) => message);
  assert.equal(replaced.rows[0].id, id);
  assert.deepEqual(replaced.messages, []);
  assert.deepEqual(replaced.earlierMessages, earlier);
  assert.deepEqual(replaced.proposal, []);
  assert.deepEqual(replaced.items, {});
  await reject(change(env, replaced, { action: "useDraft", items: original.proposal, removedIds: [] }), 404);
  await reject(run(env, original, chat, () => assert.fail("old run was repeated")), 409);

  const next = await run(env, replaced, { ...chat, question: "Ask about the replacement records." }, current => {
    assert.deepEqual(current.messages, []);
    return result();
  });
  assert.deepEqual((await upload(env, original, replace)).messages, next.messages);
  assert.deepEqual((await upload(env, original, replace)).earlierMessages, earlier);
  const decided = await change(env, next, { action: "decision", id, decision: "assumed", note: "Accountant verified the replacement payment." });
  const transcript = [...earlier, ...next.messages.map(({ transactionIds, documentIds, ...message }) => message)];
  assert.deepEqual(decided.earlierMessages, transcript);
  assert.deepEqual(decided.messages, []);

  const review = await run(env, decided, { mode: "review", requestId: "review" }, () => result());
  const sample = await change(env, review, { action: "sample", confirmed: true });
  const [{ transactionIds, documentIds, ...reviewMessage }] = review.messages;
  transcript.push(reviewMessage);
  assert.deepEqual(sample.earlierMessages, transcript);
  assert.deepEqual(sample.messages, []);
  const current = await run(env, sample, chat, () => result());
  const otherMonth = await change(env, current, { action: "select", period: "2026-10" });
  const otherCompany = await change(env, otherMonth, { action: "select", companyId: "meranti", period: "2026-11" });
  const otherAccount = await readWorkspace({ ...env, KINO_ACCOUNTANT_USER_ID: undefined }, "other");
  for (const workspace of [otherMonth, otherCompany, otherAccount]) {
    assert.deepEqual(workspace.messages, []);
    assert.deepEqual(workspace.earlierMessages, []);
  }
  const returned = await change(env, otherCompany, { action: "select", companyId: "primary" });
  assert.deepEqual(returned.messages, current.messages);
  assert.deepEqual(returned.earlierMessages, transcript);
  assert.deepEqual((await read(env)).earlierMessages, transcript);
});

test("a failed D1 publication removes the staged original and can be retried safely", async () => {
  const env = setup();
  const initial = await read(env);
  const batch = env.DB.batch;
  env.DB.batch = async () => { throw new Error("Synthetic D1 write failure"); };
  await reject(upload(env, initial), 503);
  assert.equal((await read(env)).revision, initial.revision);
  assert.equal(env.objects.size, 0);
  env.DB.batch = batch;
  assert.equal((await upload(env, initial)).rows.length, 1);
  assert.equal(env.objects.size, 1);
});

test("an acknowledged run reply from an older evidence revision is discarded", async () => {
  const env = setup();
  const initial = await read(env);
  const started = pending();
  const release = pending();
  const command = { mode: "review", requestId: "review" };
  const attempt = reject(run(env, initial, command, async () => { started.resolve(); await release.promise; return result(); }), 409);
  await started.promise;
  const sample = await change(env, initial, { action: "sample" });
  const reviewed = await run(env, sample, command, () => result());
  release.resolve();
  await attempt;
  assert.equal((await read(env)).messages[0].id, reviewed.messages[0].id);
  assert.equal((await read(env)).activity.filter(entry => entry.event === "Assistant review completed").length, 1);
});

test("only the current version can sign an exception-free month, and the signed month stays locked", async () => {
  const env = setup();
  const imported = await upload(env, await read(env));
  const decided = await change(env, imported, { action: "decision", id: imported.rows[0].id, decision: "assumed", note: "The accountant confirmed the purchase." });
  await reject(change(env, decided, { action: "sign", version: imported.version }), 409);
  const signed = await change(env, decided, { action: "sign" });
  assert.equal(signed.signed, true);
  await reject(upload(env, signed, { kind: "proof", requestId: "late-proof" }), 409);
  await reject(change(env, signed, { action: "decision", id: imported.rows[0].id, decision: "dismissed", note: "Late change." }), 409);
  assert.equal((await read(env)).rows[0].decision, "assumed");
});

test("a workspace with over 2 MB of UTF-8 privacy history stays readable and editable", async () => {
  const env = setup();
  const empty = await read(env);
  const sample = await change(env, empty, { action: "sample" });
  const row = sample.rows.find(row => row.open);
  const privacy = { local: false, context: ("a" + String.fromCodePoint(0x1f9fe)).repeat(450_000) };
  const command = { mode: "review", requestId: "review" };
  const reviewed = await run(env, sample, command, () => result([], { privacy }));
  const concurrent = await Promise.allSettled([
    change(env, reviewed, { action: "saveDraft", items: [{ id: row.id, text: "Please explain this payment." }] }),
    change(env, reviewed, { action: "saveDraft", items: [{ id: row.id, text: "Please send an invoice." }] }),
  ]);
  assert.equal(concurrent.filter(result => result.status === "fulfilled").length, 1);
  assert.equal(concurrent.find(result => result.status === "rejected").reason.status, 409);
  const saved = concurrent.find(result => result.status === "fulfilled").value;
  assert.equal(saved.version, reviewed.version + 1);
  const reopened = await read(env);
  assert.deepEqual(reopened.items, saved.items);
  assert.equal(reopened.messages[0].privacy.context, privacy.context);
  assert.equal((await run(env, sample, command, () => assert.fail("review was repeated"))).version, saved.version);
  const chunks = env.sqlite.prepare(`SELECT count(*) AS amount, count(DISTINCT generation) AS generations,
    max(length(CAST(content AS BLOB))) AS largest FROM workspace_state_chunks`).get();
  assert.ok(chunks.amount > 1);
  assert.equal(chunks.generations, 1);
  assert.ok(chunks.largest < 2_000_000);
});

test("a workspace written before chunk storage migrates on its next edit", async () => {
  const env = setup();
  const initial = await read(env);
  const legacy = env.sqlite.prepare("SELECT state FROM workspaces WHERE company_id = 'primary'").get();
  const state = JSON.parse(legacy.state);
  delete state.earlierMessages;
  const message = { id: "legacy", role: "assistant", content: "Existing answer.", privacy: { local: true } };
  state.messages.push({ ...message, transactionIds: ["t1"] });
  state.activity.push({ time: "2026-12-01T01:00:00Z", event: "Legacy event", detail: "Keep this activity." });
  env.sqlite.prepare("UPDATE workspaces SET state = ? WHERE company_id = 'primary'").run(JSON.stringify(state));
  const reopened = await read(env);
  assert.equal(reopened.activity[0].event, "Legacy event");
  assert.deepEqual(reopened.messages, state.messages);
  assert.deepEqual(reopened.earlierMessages, []);
  const updated = await change(env, initial, { action: "sample" });
  assert.equal(updated.activity[0].event, "Legacy event");
  assert.deepEqual(updated.messages, []);
  assert.deepEqual(updated.earlierMessages, [message]);
  assert.equal(updated.rows.length, 38);
  assert.equal(env.sqlite.prepare("SELECT state FROM workspaces WHERE company_id = 'primary'").get().state, "{}");
});

test("Inkling keeps its workspace lease past one minute and rejects results at three minutes", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const env = setup();
  const initial = await read(env);
  const started = pending();
  const release = pending();
  const command = { mode: "chat", requestId: "inkling-long", question: "Which payments need proof?" };
  const first = run(env, initial, command, async () => {
    started.resolve();
    await release.promise;
    return result();
  });
  await started.promise;
  now += 61_000;
  try {
    await reject(run(env, initial, { ...command, requestId: "inkling-concurrent" }, () => result()), 409);
  } finally {
    release.resolve();
    await first;
  }
  assert.equal((await read(env)).messages.length, 2);

  const expired = { ...command, requestId: "inkling-expired" };
  await reject(run(env, initial, expired, () => {
    now += 180_000;
    return result();
  }), 409);
  assert.equal((await read(env)).messages.length, 2);
  assert.equal((await run(env, initial, expired, () => result())).messages.length, 4);
});

test("explicit Nemotron keeps its one-minute workspace lease", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const env = { ...setup(), NVIDIA_MODEL: "nvidia/nemotron-3.5-lightning-30b-a3b" };
  const initial = await read(env);
  await reject(run(env, initial, { mode: "chat", requestId: "nemotron-expired", question: "Which payments need proof?" }, () => {
    now += 61_000;
    return result();
  }), 409);
  assert.deepEqual((await read(env)).messages, []);
});

test("a full-length chat answer saves and replays with its greeting within the existing body limit", async () => {
  const env = setup();
  const initial = await read(env);
  const query = { mode: "chat", question: "What needs proof?", requestId: "chat-max" };
  const archived = "Hi! The previous reply stays as saved.";
  await run(env, initial, { ...query, requestId: "archived-reply" }, () => result([], { answer: archived }));
  const answer = "Hi! \u{1F44B} " + "e".repeat(3999) + ".";
  const first = await run(env, initial, query, () => result([], { answer }));
  assert.equal(first.messages.at(-1).content, answer);
  assert.equal(first.messages[1].content, archived);
  const replay = await run(env, initial, query, () => assert.fail("replay reran"));
  assert.deepEqual(replay.messages, first.messages);
  await reject(run(env, initial, { ...query, requestId: "chat-too-long" }, () => result([], { answer: answer + "x" })), 502);
  await reject(run(env, initial, { mode: "review", requestId: "review" }, () => result([], { answer })), 502);
});
