import assert from "node:assert/strict";
import test from "node:test";
import { answerQuestion } from "../backend/assistant/index.js";

const company = { id: "demo-a", name: "Seng Hin Trading Sdn Bhd", contactName: "Private Name" };
const snapshot = {
  company, companies: [company, { id: "demo-b", name: "Bayu Retail Sdn Bhd" }],
  period: "2026-11", revision: "rev-1", selection: "sel-1",
  rows: [{ id: "t1", date: "2026-11-01", amount: -1180, party: "Synthetic Supplier", ref: "INTERNAL REF", status: "missing", open: true, flags: [], documents: [] }],
  docs: [], messages: [],
};
const command = { mode: "chat", companyId: company.id, period: snapshot.period, revision: snapshot.revision, selection: snapshot.selection };
const ask = (question, env = {}) => answerQuestion(snapshot, { ...command, question }, env);

test("common help, meetings and other companies are answered locally without a key", async () => {
  const help = await ask("What can you do?");
  assert.match(help.answer, /summarize this company/);
  assert.deepEqual(help.privacy, { local: true });
  assert.match((await ask("Draft a meeting agenda")).answer, /outside my scope/);
  assert.match((await ask("Show transactions for Bayu Retail Sdn Bhd")).answer, /selected|viewing/i);
  await assert.rejects(ask("What happened with the RM 1,180 payment?"), { status: 503 });
  await assert.rejects(answerQuestion(snapshot, { ...command, companyId: "demo-b", question: "Help" }, {}), { status: 409 });
});

const complete = output => Response.json({ status: "completed", output });
const message = value => ({ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(value) }] });

test("a grounded follow-up sends only masked context and returns the precise tool output", async (t) => {
  const sent = [];
  const mock = t.mock.method(globalThis, "fetch", async (_url, options) => {
    const payload = JSON.parse(options.body);
    sent.push(payload.input);
    if (sent.length === 1) return complete([message({ topic: "evidence" })]);
    if (sent.length === 2) {
      return complete([{ type: "function_call", call_id: "tool-1", name: "inspect_evidence", arguments: JSON.stringify({ transactionIds: ["t1"], documentIds: [], parties: [], dates: [], amounts: [] }) }]);
    }
    return complete([message({ answer: "Party 1 needs proof.", transactionIds: ["t1"], documentIds: [], draftItems: [] })]);
  });
  const result = await ask("What about Synthetic Supplier and Private Name?", { OPENAI_API_KEY: "synthetic-test-key" });
  assert.equal(mock.mock.callCount(), 3);
  assert.match(result.answer, /Synthetic Supplier/);
  assert.deepEqual(result.transactionIds, ["t1"]);
  assert.deepEqual(result.privacy.turns, sent[1]);
  assert.deepEqual(result.privacy.toolOutputs, sent[2].filter(input => input.type === "function_call_output"));
  assert.doesNotMatch(JSON.stringify(sent), /Synthetic Supplier|Private Name|INTERNAL REF/);
});

test("rate limits retain a retry interval and keep provider error details private", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("private provider details", {
    status: 429, headers: { "Retry-After": "17" },
  }));
  await assert.rejects(ask("What happened with the RM 1,180 payment?", { OPENAI_API_KEY: "synthetic-test-key" }), error =>
    error.status === 429 && error.retryAfterSeconds === 17 && !error.message.includes("private provider details"));
});

test("provider redirects are rejected without resending credentials", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push({ url, redirect: options.redirect, authorization: options.headers.Authorization });
    return new Response(null, { status: 302, headers: { Location: "https://example.test/redirect" } });
  });
  await assert.rejects(ask("What happened with the RM 1,180 payment?", { OPENAI_API_KEY: "synthetic-test-key" }),
    { status: 502, message: "The assistant service could not complete the request." });
  assert.deepEqual(requests, [{
    url: "https://api.openai.com/v1/responses", redirect: "manual", authorization: "Bearer synthetic-test-key",
  }]);
});

test("citations require records actually read by a tool", async (t) => {
  const upstream = [
    complete([message({ topic: "evidence" })]),
    complete([{ type: "function_call", call_id: "summary", name: "workspace_summary", arguments: "{}" }]),
    complete([message({ answer: "Needs proof.", transactionIds: ["t1"], documentIds: [], draftItems: [] })]),
  ];
  t.mock.method(globalThis, "fetch", async () => upstream.shift());
  await assert.rejects(ask("What happened with the RM 1,180 payment?", { OPENAI_API_KEY: "synthetic-test-key" }), { status: 502 });
});

test("review periods and natural evidence dates survive masking without leaking possessive names", async () => {
  const { buildMaskedContext } = await import("../backend/assistant/context.js");
  const { sampleData, check } = await import("../design-reference/data.js");
  const sample = sampleData();
  const { mask } = buildMaskedContext(sample, check(sample), company, "2026-11");
  assert.match(mask("Transactions in October"), /\[other month\]/);
  assert.match(mask("October transactions"), /\[other month\]/);
  assert.match(mask("2026-10 transactions"), /\[other month\]/);
  assert.match(mask("November transactions"), /\[current month\]/);
  assert.match(mask("2026-11 transactions"), /\[current month\]/);
  assert.match(mask("October 2025 transactions"), /\[other month\]/);
  assert.doesNotMatch(mask("May I find the invoice?"), /\[other month\]/);
  assert.match(mask("payments on 17 and 18 November"), /2026-11-17 and 2026-11-18/);
  for (const party of ["Soon Lee Industrial's", "Soon Lee Industrial’s", "Soon Lee's", "Soon Lee’s"]) {
    const result = mask("Show " + party + " invoice");
    assert.match(result, /Party \d+/);
    assert.doesNotMatch(result, /soon|lee|industrial/i);
  }
  for (const period of ["October", "2026-10", "October 2026"]) {
    const reply = await ask("Show the transactions for " + period);
    assert.deepEqual(reply.privacy, { local: true });
    assert.match(reply.answer, /month selector/);
  }
});

test("sample review grounds duplicate invoices and quotations, then preserves references in a follow-up", async (t) => {
  const { sampleData, check } = await import("../design-reference/data.js");
  const demo = sampleData();
  const sample = { ...snapshot, rows: check(demo), docs: demo.docs };
  const open = sample.rows.filter(row => row.open);
  const invoice = sample.rows.find(row => row.id === "t1").documents[0];
  const quotation = sample.docs.find(doc => doc.type === "Quotation");
  const readExceptions = { type: "function_call", call_id: "exceptions", name: "list_open_exceptions", arguments: "{}" };
  const readDuplicate = {
    type: "function_call", call_id: "duplicate", name: "inspect_evidence",
    arguments: JSON.stringify({ transactionIds: ["t2"], documentIds: [], parties: [], dates: [], amounts: [] }),
  };
  const provider = [
    complete([readExceptions]),
    complete([message({
      answer: "38 statement rows, 48 documents and five open rows.",
      transactionIds: open.map(row => row.id), documentIds: [invoice.id, quotation.id],
      draftItems: open.map(row => ({ id: row.id, text: "Please clarify this payment." })),
    })]),
    complete([message({ topic: "evidence" })]),
    complete([readDuplicate]),
    complete([message({
      answer: "The two RM 1,180 payments share one supplier invoice.",
      transactionIds: ["t2"], documentIds: [invoice.id],
      draftItems: [{ id: "t2", text: "Were these separate purchases? Please send the second invoice." }],
    })]),
  ];
  const wire = [];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    wire.push(JSON.parse(options.body));
    return provider.shift();
  });
  const env = { OPENAI_API_KEY: "synthetic-test-key" };
  const review = await answerQuestion(sample, { ...command, mode: "review" }, env);
  assert.deepEqual(review.draftItems.map(item => item.id), open.map(row => row.id));
  assert.equal(wire[0].tool_choice.name, "list_open_exceptions");
  const reviewEvidence = JSON.parse(review.privacy.toolOutputs[0].output);
  assert.deepEqual(
    [reviewEvidence.summary.totalRows, reviewEvidence.summary.totalDocuments, reviewEvidence.summary.openRows],
    [38, 48, 5],
  );
  assert.equal(Object.keys(reviewEvidence.summary.openFlagCounts).length, 4);
  assert.ok(reviewEvidence.rows.find(row => row.id === "t1").documents.includes(invoice.id));
  assert.ok(reviewEvidence.rows.find(row => row.id === "t2").relatedTransactionIds.includes("t1"));
  assert.ok(reviewEvidence.rows.find(row => row.id === "t4").quotationIds.includes(quotation.id));
  assert.equal(reviewEvidence.documents.find(doc => doc.id === quotation.id).type, "Quotation");

  sample.messages = [
    { role: "user", content: "Explain the payments on 17 and 18 November." },
    { role: "assistant", content: "Soon Lee Industrial’s two payments share one invoice.", transactionIds: ["t1", "t2"], documentIds: [invoice.id] },
  ];
  const followup = await answerQuestion(sample, { ...command, question: "What should I ask about those?" }, env);
  assert.match(wire[3].input[0].content, /2026-11-17 and 2026-11-18/);
  assert.match(wire[3].input[1].content, new RegExp("Evidence IDs: t1, t2, " + invoice.id));
  assert.doesNotMatch(JSON.stringify(wire), /Soon Lee|Ah Seng|QT-2400/);
  assert.deepEqual(new Set(followup.transactionIds), new Set(["t1", "t2"]));
  assert.deepEqual(followup.documentIds, [invoice.id]);
  assert.equal(followup.draftItems[0].id, "t2");
});
