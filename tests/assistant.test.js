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
  assert.match(help.answer, /^Hi! \u{1F44B} I can help you review flagged payments/iu);
  assert.match(help.answer, /questions for your client/i);
  assert.deepEqual(help.privacy, { local: true });
  const meeting = await ask("Can you set up a meeting agenda?");
  assert.match(meeting.answer, /^Hi! \u{1F44B} I can.t plan meetings/iu);
  assert.match(meeting.answer, /client question.*flagged payment/i);
  assert.deepEqual(meeting.privacy, { local: true });
  assert.deepEqual(meeting.draftItems, []);
  assert.match((await ask("Show transactions for Bayu Retail Sdn Bhd")).answer, /selected|viewing/i);
  await assert.rejects(ask("What happened with the RM 1,180 payment?"), { status: 503 });
  await assert.rejects(answerQuestion(snapshot, { ...command, companyId: "demo-b", question: "Help" }, {}), { status: 409 });
});

const complete = value => completionContent(JSON.stringify(value));
const nativeCall = ({ tool, arguments: args }, id = "call_lookup") => ({
  id, type: "function", function: { name: tool, arguments: JSON.stringify(args) },
});
const toolReply = (...calls) => Response.json({ choices: [{
  message: { role: "assistant", content: null, reasoning_content: "private internal reasoning", tool_calls: calls },
  finish_reason: "tool_calls",
}] });
const lookupReply = value => toolReply(nativeCall(value));
const completionContent = content => Response.json({
  choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }],
});
const inspect = ids => ({
  tool: "inspect_evidence",
  arguments: { transactionIds: ids, documentIds: [], parties: [], dates: [], amounts: [] },
});

test("a grounded follow-up sends only masked context and returns the precise tool output", async (t) => {
  const sent = [];
  const mock = t.mock.method(globalThis, "fetch", async (_url, options) => {
    const payload = JSON.parse(options.body);
    assert.equal(payload.stream, false);
    assert.equal(options.headers.Accept, "application/json");
    assert.equal(payload.reasoning_effort, "low");
    assert.ok(!Object.hasOwn(payload, "chat_template_kwargs"));
    if (sent.length === 0) {
      assert.equal(payload.tools, undefined);
      assert.equal(payload.temperature, 0.1);
      assert.equal(payload.response_format.type, "json_schema");
      assert.equal(payload.response_format.json_schema.name, "kino_chat_topic");
      assert.equal(payload.response_format.json_schema.strict, true);
      const topicSchema = payload.response_format.json_schema.schema;
      assert.deepEqual(topicSchema.required, ["topic"]);
      assert.equal(topicSchema.additionalProperties, false);
      assert.ok(topicSchema.properties.topic.enum.includes("evidence"));
    } else {
      assert.deepEqual(payload.tools.map(tool => tool.function.name).sort(), [
        "inspect_evidence", "list_open_exceptions", "workspace_summary",
      ]);
      assert.ok(payload.tools.every(tool => tool.function.strict === true));
      assert.equal(payload.temperature, 0.1);
      assert.equal(payload.tool_choice, sent.length === 1 ? "required" : "auto");
      const system = payload.messages[0].content;
      assert.match(system, /internal record IDs only in transactionIds, documentIds and draftItems\[\]\.id/i);
      assert.match(system, /no linked proof.*one simple sentence/i);
      assert.match(system, /partial match.*Amount mismatch.*bank amount, linked total and difference/i);
    }
    assert.equal(payload.model, "thinkingmachines/inkling-2-small");
    assert.ok(payload.max_tokens > 0 && payload.max_tokens <= 8192);
    assert.ok(payload.messages.every(message =>
      ["system", "user", "assistant", "tool"].includes(message.role)));
    sent.push(payload.messages);
    if (sent.length === 1) return complete({ topic: "evidence" });
    if (sent.length === 2) {
      return lookupReply(inspect(["t1"]));
    }
    return complete({ answer: "Party 1 needs proof.", transactionIds: ["t1"], documentIds: [], draftItems: [] });
  });
  const result = await ask("What about Synthetic Supplier and Private Name?", { NVIDIA_API_KEY: "synthetic-test-key" });
  assert.equal(mock.mock.callCount(), 3);
  assert.match(result.answer, /Synthetic Supplier/);
  assert.deepEqual(result.transactionIds, ["t1"]);
  assert.deepEqual(result.privacy, {
    local: false, provider: "NVIDIA NIM", model: "thinkingmachines/inkling-2-small",
    requests: sent.map(messages => ({ messages })),
  });
  assert.deepEqual(sent[2].at(-2), { role: "assistant", content: null, tool_calls: [nativeCall(inspect(["t1"]))] });
  assert.equal(sent[2].at(-1).role, "tool");
  assert.equal(sent[2].at(-1).tool_call_id, "call_lookup");
  assert.doesNotMatch(JSON.stringify(sent), /private internal reasoning/);
  const lookup = JSON.parse(sent[2].at(-1).content);
  assert.equal(lookup.tool, "inspect_evidence");
  assert.equal(lookup.result.rows[0].id, "t1");
  assert.doesNotMatch(JSON.stringify(sent), /Synthetic Supplier|Private Name|INTERNAL REF/);
});

test("rate limits retain a retry interval and keep provider error details private", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("private provider details", {
    status: 429, headers: { "Retry-After": "17" },
  }));
  await assert.rejects(ask("What happened with the RM 1,180 payment?", { NVIDIA_API_KEY: "synthetic-test-key" }), error =>
    error.status === 429 && error.retryAfterSeconds === 17 && !error.message.includes("private provider details"));
});

test("provider redirects are rejected without resending credentials", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push({ url, redirect: options.redirect, authorization: options.headers.Authorization });
    return new Response(null, { status: 302, headers: { Location: "https://example.test/redirect" } });
  });
  await assert.rejects(ask("What happened with the RM 1,180 payment?", { NVIDIA_API_KEY: "synthetic-test-key" }),
    { status: 502, message: "The assistant service could not complete the request." });
  assert.deepEqual(requests, [{
    url: "https://integrate.api.nvidia.com/v1/chat/completions", redirect: "manual", authorization: "Bearer synthetic-test-key",
  }]);
});

test("citations require records actually read by a tool", async (t) => {
  const upstream = [
    complete({ topic: "evidence" }),
    lookupReply({ tool: "workspace_summary", arguments: {} }),
    complete({ answer: "Needs proof.", transactionIds: ["t1"], documentIds: [], draftItems: [] }),
    complete({ answer: "Still unsupported.", transactionIds: ["t1"], documentIds: [], draftItems: [] }),
  ];
  t.mock.method(globalThis, "fetch", async () => upstream.shift());
  await assert.rejects(ask("What happened with the RM 1,180 payment?", { NVIDIA_API_KEY: "synthetic-test-key" }), { status: 502 });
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
    assert.match(reply.answer, /month.*year/i);
  }
});

test("sample review grounds duplicate invoices and quotations, then preserves references in a follow-up", async (t) => {
  const { sampleData, check } = await import("../design-reference/data.js");
  const demo = sampleData();
  const sample = { ...snapshot, rows: check(demo), docs: demo.docs };
  const open = sample.rows.filter(row => row.open);
  const invoice = sample.rows.find(row => row.id === "t1").documents[0];
  const quotation = sample.docs.find(doc => doc.type === "Quotation");
  const provider = [
    complete({
      answer: "38 statement rows, 48 documents and five open rows.",
      transactionIds: open.map(row => row.id), documentIds: [invoice.id, quotation.id],
      draftItems: open.map(row => ({ id: row.id, text: "Please clarify this payment." })),
    }),
    complete({ topic: "evidence" }),
    lookupReply(inspect(["t2"])),
    complete({
      answer: "The two RM 1,180 payments share one supplier invoice.",
      transactionIds: ["t2"], documentIds: [invoice.id],
      draftItems: [{ id: "t2", text: "Were these separate purchases? Please send the second invoice." }],
    }),
  ];
  const wire = [];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    wire.push(JSON.parse(options.body));
    return provider.shift();
  });
  const env = { NVIDIA_API_KEY: "synthetic-test-key" };
  const review = await answerQuestion(sample, { ...command, mode: "review" }, env);
  assert.equal(review.answer, "38 statement rows, 48 documents and five open rows.");
  assert.deepEqual(review.draftItems,
    open.map(row => ({ id: row.id, text: "Please clarify this payment." })));
  assert.equal(wire[0].tools, undefined);
  assert.equal(wire[0].messages.length, 2);
  const reviewPrompt = wire[0].messages.at(-1).content;
  assert.match(reviewPrompt, /Review the current month/);
  const lookup = JSON.parse(reviewPrompt.split("\n").at(-1));
  assert.equal(lookup.tool, "list_open_exceptions");
  const reviewEvidence = lookup.result;
  const format = wire[0].response_format;
  assert.equal(format.type, "json_schema");
  assert.equal(format.json_schema.name, "kino_review");
  assert.equal(format.json_schema.strict, true);
  const { draftItems, transactionIds, documentIds } = format.json_schema.schema.properties;
  assert.deepEqual(draftItems.items.properties.id.enum, open.map(row => row.id));
  assert.equal(draftItems.minItems, open.length);
  assert.equal(draftItems.maxItems, open.length);
  assert.deepEqual(transactionIds.items.enum, reviewEvidence.rows.map(row => row.id));
  assert.deepEqual(documentIds.items.enum, reviewEvidence.documents.map(doc => doc.id));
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
  assert.equal(wire[1].messages.length, 2);
  assert.match(wire[1].messages[1].content, /what should i ask about those/i);
  assert.match(wire[2].messages[1].content, /2026-11-17 and 2026-11-18/);
  assert.match(wire[2].messages[2].content, new RegExp("Evidence IDs: t1, t2, " + invoice.id));
  assert.doesNotMatch(JSON.stringify(wire), /Soon Lee|Ah Seng|QT-2400/);
  assert.deepEqual(new Set(followup.transactionIds), new Set(["t1", "t2"]));
  assert.deepEqual(followup.documentIds, [invoice.id]);
  assert.equal(followup.draftItems[0].id, "t2");
});

test("a blank NVIDIA key stays unavailable even when an old credential is present", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Unexpected login attempt");
  });
  await assert.rejects(ask("What happened with the RM 1,180 payment?", {
    NVIDIA_API_KEY: "  ", NOUS_API_KEY: "retired-test-key", OPENAI_API_KEY: "other-retired-test-key",
  }), { status: 503, code: "provider_credentials" });
  assert.equal(mock.mock.callCount(), 0);
});

test("free allocation exhaustion is distinct from rate limits", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("private billing details", { status: 402 }));
  await assert.rejects(ask("What happened with the RM 1,180 payment?", { NVIDIA_API_KEY: "synthetic-test-key" }), error =>
    error.status === 503 && error.code === "provider_credits" && /free/i.test(error.message) &&
    !error.message.includes("private billing details"));
});

test("reasoning wrappers are discarded with an allowlisted model override", async (t) => {
  const requests = [];
  const final = { answer: "Needs proof.", transactionIds: ["t1"], documentIds: [], draftItems: [] };
  const replies = [
    completionContent("<think>private internal reasoning</think>\n```json\n" + JSON.stringify({topic:"evidence"}) + "\n```"),
    lookupReply(inspect(["t1"])),
    complete(final),
  ];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return replies.shift();
  });
  const result = await ask("What happened with the RM 1,180 payment?", {
    NVIDIA_API_KEY: "synthetic-test-key", NVIDIA_MODEL: " nvidia/nemotron-3.5-super-vl-120b-a12b ",
  });
  assert.deepEqual(result.transactionIds, ["t1"]);
  assert.equal(result.privacy.model, "nvidia/nemotron-3.5-super-vl-120b-a12b");
  for (const request of requests) {
    assert.equal(request.model, "nvidia/nemotron-3.5-super-vl-120b-a12b");
    assert.deepEqual(request.chat_template_kwargs, { enable_thinking: false });
    assert.ok(!Object.hasOwn(request, "reasoning_effort"));
  }
  assert.doesNotMatch(JSON.stringify(result.privacy), /private internal reasoning/);
});

test("no answer is accepted before reading evidence or with unexpected fields", async (t) => {
  const final = { answer: "Needs proof.", transactionIds: [], documentIds: [], draftItems: [] };
  let replies;
  t.mock.method(globalThis, "fetch", async () => replies.shift());
  for (const messages of [
    [complete(final)],
    [lookupReply({ tool: "workspace_summary", arguments: {} }), complete({ ...final, extra: "private output" }), complete({ ...final, extra: "still private" })],
    [
      toolReply(nativeCall({ tool: "inspect_evidence", arguments: { amounts: [1180] } }, "call_bad_first")),
      toolReply(nativeCall({ tool: "inspect_evidence", arguments: { amounts: [1180] } }, "call_bad_second")),
    ],
    [lookupReply({ tool: "delete_evidence", arguments: {} })],
    [completionContent("private output " + JSON.stringify(final))],
  ]) {
    replies = [complete({ topic: "evidence" }), ...messages];
    await assert.rejects(ask("What happened with the RM 1,180 payment?", { NVIDIA_API_KEY: "synthetic-test-key" }),
      { status: 502, message: "The assistant could not verify its response against this workspace." });
    assert.equal(replies.length, 0);
  }
});

test("rejects a provider completion authored by anyone other than the assistant", async (t) => {
  const replies = [
    complete({ topic: "evidence" }),
    Response.json({ choices: [{
      message: { role: "user", content: '{"tool":"workspace_summary","arguments":{}}' },
      finish_reason: "stop",
    }] }),
    complete({ answer: "Needs proof.", transactionIds: [], documentIds: [], draftItems: [] }),
  ];
  t.mock.method(globalThis, "fetch", async () => replies.shift());
  await assert.rejects(ask("What happened with the RM 1,180 payment?", {
    NVIDIA_API_KEY: "synthetic-test-key",
  }), { code: "invalid_provider_response" });
  assert.equal(replies.length, 1);
});

test("provider response size and number of tool loops are bounded", async (t) => {
  let replies;
  const mock = t.mock.method(globalThis, "fetch", async () => replies.shift());
  const env = { NVIDIA_API_KEY: "synthetic-test-key" };
  replies = [complete({ topic: "evidence" }), completionContent("x".repeat(96_001))];
  await assert.rejects(ask("What happened with the RM 1,180 payment?", env), { code: "invalid_provider_response" });
  assert.equal(mock.mock.callCount(), 2);
  const summary = { tool: "workspace_summary", arguments: {} };
  replies = [complete({ topic: "evidence" }), ...Array.from({ length: 7 }, (_, round) => toolReply(nativeCall(summary, "call_" + round)))];
  await assert.rejects(ask("What happened with the RM 1,180 payment?", env), { code: "invalid_provider_response" });
  assert.equal(mock.mock.callCount(), 9);
  assert.equal(replies.length, 1);
});

test("lookup arguments replay only evidence already present in the masked workspace", async (t) => {
  const requests = [];
  const final = { answer: "Party 1 needs proof.", transactionIds: ["t1"], documentIds: [], draftItems: [] };
  const replies = [
    complete({ topic: "evidence" }),
    lookupReply({ tool: "inspect_evidence", arguments: {
      transactionIds: ["t1", "private replay value"], documentIds: [],
      parties: ["raw name"], dates: ["2026-10-01"], amounts: [1180, 1180, 9000],
    } }),
    complete(final),
  ];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return replies.shift();
  });
  const result = await ask("What happened with the RM 1,180 payment?", { NVIDIA_API_KEY: "synthetic-test-key" });
  assert.deepEqual(result.transactionIds, ["t1"]);
  assert.doesNotMatch(JSON.stringify(requests), /private replay value|raw name|2026-10-01|9000/);
  assert.deepEqual(JSON.parse(requests.at(-1).messages.at(-2).tool_calls[0].function.arguments), {
    transactionIds: ["t1"], documentIds: [], parties: [], dates: [], amounts: [1180],
  });
});

test("summary answers receive actual recorded totals without receiving transaction rows", async (t) => {
  const requests = [];
  const replies = [
    complete({ topic: "evidence" }),
    lookupReply({ tool: "workspace_summary", arguments: {} }),
    complete({ answer: "This month paid out RM 1,180.", transactionIds: [], documentIds: [], draftItems: [] }),
  ];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return replies.shift();
  });
  const result = await ask("How much did this company pay out in November?", { NVIDIA_API_KEY: "synthetic-test-key" });
  const lookup = JSON.parse(requests.at(-1).messages.at(-1).content);
  assert.equal(lookup.tool, "workspace_summary");
  assert.equal(lookup.result.moneyOut, 1180);
  assert.equal(lookup.result.moneyIn, 0);
  assert.ok(!Object.hasOwn(lookup.result, "rows"));
  assert.match(result.answer, /RM 1,180/);
  assert.deepEqual(result.transactionIds, []);
});

test("accepts only stopped, non-refused NVIDIA completions", async (t) => {
  const content = JSON.stringify({ topic: "review_help" });
  let response;
  t.mock.method(globalThis, "fetch", async () => response);
  const askAboutKino = () => ask("How does Kino decide which payments need review?", {
    NVIDIA_API_KEY: "synthetic-test-key",
  });
  for (const choice of [
    { message: { role: "assistant", content }, finish_reason: "length" },
    { message: { role: "assistant", content }, finish_reason: "content_filter" },
    { message: { role: "assistant", content }, finish_reason: "tool_calls" },
    { message: { role: "assistant", content } },
    { message: { role: "assistant", content, refusal: "private refusal" }, finish_reason: "stop" },
    { message: { role: "assistant", content, refusal: "" }, finish_reason: "stop" },
  ]) {
    response = Response.json({ choices: [choice] });
    await assert.rejects(askAboutKino(), {
      status: 502, message: "The assistant could not verify its response against this workspace.",
    });
  }
  response = Response.json({ choices: [{
    message: { role: "assistant", content, refusal: null }, finish_reason: "stop",
  }] });
  assert.match((await askAboutKino()).answer, /matches bank rows/);
});

const requestUuid = "3fa85f64-5717-4562-b3fc-2c963f66afa6";
const statusUrl = "https://api.nvcf.nvidia.com/v2/nvcf/exec/status/" + requestUuid;
const pending = id => new Response(null, { status: 202, headers: { "NVCF-REQID": id, Location: "https://example.test/steal" } });

test("an unknown NVIDIA model fails safely before dispatch", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async () => Response.error());
  await assert.rejects(ask("What happened with the RM 1,180 payment?", {
    NVIDIA_API_KEY: "synthetic-test-key", NVIDIA_MODEL: "unknown-model",
  }), { status: 503, code: "provider_model" });
  assert.equal(mock.mock.callCount(), 0);
});

test("a UUID 202 response is polled with GET on the fixed NVIDIA status path", async (t) => {
  const requests = [];
  let accepted = pending(requestUuid);
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push({ url, method: options.method, redirect: options.redirect, authorization: options.headers.Authorization, body: options.body });
    return options.method === "POST" ? accepted : complete({ topic: "review_help" });
  });
  for (const headerOrBody of [
    pending(requestUuid),
    Response.json({ requestId: requestUuid, url: "https://example.test/steal" }, { status: 202 }),
  ]) {
    accepted = headerOrBody;
    const result = await ask("How does Kino decide which payments need review?", { NVIDIA_API_KEY: "synthetic-test-key" });
    assert.match(result.answer, /matches bank rows/);
    assert.equal(result.privacy.requests.length, 1);
    assert.deepEqual(result.privacy.requests[0].messages, JSON.parse(requests.at(-2).body).messages);
    assert.deepEqual(requests.at(-1), {
      url: statusUrl, method: "GET", redirect: "manual", authorization: "Bearer synthetic-test-key", body: undefined,
    });
  }
});

test("invalid pending IDs never receive a poll and provider redirects cannot change the status path", async (t) => {
  const requests = [];
  let accepted = pending(requestUuid + "/../../../other");
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push(url);
    return options.method === "POST" ? accepted : new Response(null, { status: 302, headers: { Location: "https://example.test/steal" } });
  });
  const env = { NVIDIA_API_KEY: "synthetic-test-key" };
  await assert.rejects(ask("What happened with the RM 1,180 payment?", env), { code: "invalid_provider_response" });
  assert.equal(requests.length, 1);
  accepted = pending(requestUuid);
  await assert.rejects(ask("What happened with the RM 1,180 payment?", env), { code: "provider_unavailable" });
  assert.equal(requests.length, 3);
  assert.equal(requests.at(-1), statusUrl);
});

test("pending NVIDIA requests stop after three status polls", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push(options.method);
    return pending(requestUuid);
  });
  await assert.rejects(ask("What happened with the RM 1,180 payment?", { NVIDIA_API_KEY: "synthetic-test-key" }),
    { status: 504, code: "provider_timeout" });
  assert.deepEqual(requests, ["POST", "GET", "GET", "GET"]);
});

test("tool batches pair every accepted result to its matching call ID", async (t) => {
  const requests = [];
  const summary = nativeCall({ tool: "workspace_summary", arguments: {} }, "call_summary");
  const inspectPayment = nativeCall(inspect(["t1"]), "call_evidence");
  const replies = [complete({ topic: "evidence" }), toolReply(summary, inspectPayment),
    complete({ answer: "Needs proof.", transactionIds: ["t1"], documentIds: [], draftItems: [] })];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return replies.shift();
  });
  await ask("What happened with the RM 1,180 payment?", { NVIDIA_API_KEY: "synthetic-test-key" });
  const [assistant, ...results] = requests.at(-1).messages.slice(-3);
  assert.deepEqual(assistant.tool_calls, [summary, inspectPayment]);
  assert.deepEqual(results.map(result => [result.role, result.tool_call_id, JSON.parse(result.content).tool]), [
    ["tool", "call_summary", "workspace_summary"],
    ["tool", "call_evidence", "inspect_evidence"],
  ]);
});

test("native call IDs must be unique and safe to send back within and across batches", async (t) => {
  const call = nativeCall(inspect(["t1"]), "call_evidence");
  const unsafe = { ...call, id: "raw name and account" };
  let replies;
  t.mock.method(globalThis, "fetch", async () => replies.shift());
  for (const tools of [[toolReply(unsafe)], [toolReply(call, call)], [toolReply(call), toolReply(call)]]) {
    replies = [complete({ topic: "evidence" }), ...tools];
    await assert.rejects(ask("What happened with the RM 1,180 payment?", { NVIDIA_API_KEY: "synthetic-test-key" }),
      { status: 502, code: "invalid_provider_response" });
    assert.equal(replies.length, 0);
  }
});

test("citation expansion preserves earlier duplicate evidence without adding a later unrelated lookup", async (t) => {
  const { sampleData, check } = await import("../design-reference/data.js");
  const demo = sampleData();
  const sample = { ...snapshot, rows: check(demo), docs: demo.docs };
  const invoice = sample.rows.find(row => row.id === "t1").documents[0];
  const replies = [
    complete({ topic: "evidence" }),
    toolReply(nativeCall(inspect(["t2"]), "call_first"), nativeCall(inspect(["t4"]), "call_second")),
    complete({
      answer: "The duplicate payment needs proof.",
      transactionIds: ["t2"], documentIds: [],
      draftItems: [{ id: "t2", text: "Were these separate purchases? Please send the second invoice." }],
    }),
  ];
  t.mock.method(globalThis, "fetch", async () => replies.shift());
  const result = await answerQuestion(sample, { ...command, question: "What about the possible duplicate?" },
    { NVIDIA_API_KEY: "synthetic-test-key" });
  assert.deepEqual(result.transactionIds, ["t2", "t1"]);
  assert.deepEqual(result.documentIds, [invoice.id]);
});

test("a known tool's invalid arguments get one corrective retry without replaying model values", async (t) => {
  const requests = [];
  const malformed = nativeCall({ tool: "list_open_exceptions", arguments: { party_aliases: "private invalid value" } }, "call_invalid");
  const replies = [
    complete({ topic: "evidence" }),
    toolReply(malformed),
    lookupReply({ tool: "inspect_evidence", arguments: { ...inspect([]).arguments, amounts: [1180] } }),
    complete({ answer: "Needs proof.", transactionIds: ["t1"], documentIds: [], draftItems: [] }),
  ];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return replies.shift();
  });
  const result = await ask("What happened with the RM 1,180 payment?", { NVIDIA_API_KEY: "synthetic-test-key" });
  assert.deepEqual(result.transactionIds, ["t1"]);
  assert.equal(requests.length, 4);
  assert.match(requests[2].messages[0].content, /workspace_summary.*\{\}/);
  assert.match(requests[2].messages[0].content, /list_open_exceptions.*\{\}/);
  assert.match(requests[2].messages[0].content, /"amounts":\[125\.50\]/);
  assert.match(requests[2].messages[0].content, /Retry using only the exact schemas/);
  assert.deepEqual(requests[2].messages.slice(1), requests[1].messages.slice(1));
  assert.deepEqual(result.privacy.requests.map(request => request.messages), requests.map(request => request.messages));
  assert.doesNotMatch(JSON.stringify(requests), /call_invalid|party_aliases|private invalid value/);
});

test("an invalid argument alongside a prohibited tool does not trigger a retry", async (t) => {
  const replies = [
    complete({ topic: "evidence" }),
    toolReply(nativeCall({ tool: "list_open_exceptions", arguments: { extra: "invalid" } }, "call_invalid"),
      nativeCall({ tool: "delete_evidence", arguments: {} }, "call_prohibited")),
    complete({ answer: "Never consumed.", transactionIds: [], documentIds: [], draftItems: [] }),
  ];
  const mock = t.mock.method(globalThis, "fetch", async () => replies.shift());
  await assert.rejects(ask("What happened with the RM 1,180 payment?", { NVIDIA_API_KEY: "synthetic-test-key" }),
    { status: 502, code: "invalid_provider_response" });
  assert.equal(mock.mock.callCount(), 2);
});

test("review corrects invalid draft IDs once using trusted rows and evidence only", async (t) => {
  const { sampleData, check } = await import("../design-reference/data.js");
  const demo = sampleData();
  const sample = { ...snapshot, rows: check(demo), docs: demo.docs };
  const openIds = sample.rows.filter(row => row.open).map(row => row.id);
  const valid = {
    answer: "38 statement rows, 48 documents and 5 open rows.", transactionIds: openIds, documentIds: [],
    draftItems: openIds.map(id => ({ id, text: "Please clarify the payment." })),
  };
  const bad = {
    ...valid, answer: "Rejected prose is private.",
    draftItems: valid.draftItems.map((item, i) => ({ ...item, id: "draft" + (i + 1) })),
  };
  const requests = [];
  let replies = [complete(bad), complete(valid)];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return replies.shift();
  });
  const review = () => answerQuestion(sample, { ...command, mode: "review" }, { NVIDIA_API_KEY: "synthetic-test-key" });
  const result = await review();
  assert.deepEqual(result.draftItems.map(item => item.id), openIds);
  assert.equal(requests.length, 2);
  const [first, second] = requests.map(request => request.messages[1].content);
  assert.ok(first.includes("Draft IDs: " + JSON.stringify(openIds)));
  assert.match(first, /draftItems\[\]\.id is the bank row ID/);
  assert.match(first, /Allowed document IDs: \["d\d+/);
  assert.match(second, /Use the exact bank row IDs/);
  assert.equal(first.split("\n").at(-1), second.split("\n").at(-1));
  assert.doesNotMatch(JSON.stringify(requests), /Rejected prose|draft1/);
  assert.deepEqual(result.privacy.requests.map(request => request.messages), requests.map(request => request.messages));
  replies = [complete(bad), complete(bad), complete(valid)];
  await assert.rejects(review(), { code: "invalid_provider_response" });
  assert.equal(replies.length, 1);
});

test("automatic review never retries a refused, truncated, or malformed completion", async (t) => {
  const good = {
    answer: "One row still needs proof.", transactionIds: ["t1"], documentIds: [],
    draftItems: [{ id: "t1", text: "Please provide proof." }],
  };
  let replies;
  t.mock.method(globalThis, "fetch", async () => replies.shift());
  for (const response of [
    Response.json({choices:[{ finish_reason: "length", message: { role: "assistant", content: JSON.stringify(good) } }]}),
    Response.json({choices:[{ finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(good), refusal: "private" } }]}),
    completionContent('unfinished {"answer":"untrusted'),
  ]) {
    replies = [response, complete(good)];
    await assert.rejects(answerQuestion(snapshot, { ...command, mode: "review" }, { NVIDIA_API_KEY: "synthetic-test-key" }),
      { code: "invalid_provider_response" });
    assert.equal(replies.length, 1);
  }
});

test("review schema for an empty month constrains draft and reference arrays to empty", async (t) => {
  let payload;
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    payload = JSON.parse(options.body);
    return complete({ answer: "No open rows.", transactionIds: [], documentIds: [], draftItems: [] });
  });
  const result = await answerQuestion({ ...snapshot, rows: [] }, { ...command, mode: "review" }, {
    NVIDIA_API_KEY: "synthetic-test-key",
  });
  assert.deepEqual(result.draftItems, []);
  const { draftItems, transactionIds, documentIds } = payload.response_format.json_schema.schema.properties;
  assert.equal(draftItems.maxItems, 0);
  assert.equal(draftItems.minItems, 0);
  assert.equal(transactionIds.maxItems, 0);
  assert.equal(documentIds.maxItems, 0);
});

test("plain chat prose after two native lookups gets one strict final-only request without replay", async (t) => {
  const { sampleData, check } = await import("../design-reference/data.js");
  const demo = sampleData();
  const sample = { ...snapshot, rows: check(demo), docs: demo.docs };
  const invoice = sample.rows.find(row => row.id === "t1").documents[0];
  const replies = [
    complete({ topic: "evidence" }),
    toolReply(nativeCall(inspect(["t2"]), "call_duplicate"), nativeCall(inspect(["t4"]), "call_other")),
    completionContent("Rejected plain prose includes private content."),
    complete({
      answer: "One supplier invoice supports the two payments.",
      transactionIds: ["t2"], documentIds: [invoice.id],
      draftItems: [{ id: "t2", text: "Were these payments for separate purchases?" }],
    }),
  ];
  const requests = [];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return replies.shift();
  });
  const result = await answerQuestion(sample, { ...command, question: "What about the possible duplicate?" }, {
    NVIDIA_API_KEY: "synthetic-test-key",
  });
  assert.deepEqual(result.transactionIds, ["t2", "t1"]);
  assert.deepEqual(result.documentIds, [invoice.id]);
  assert.equal(requests.length, 4);
  const [regular, formatted] = requests.slice(-2);
  assert.equal(formatted.tools, undefined);
  assert.equal(formatted.tool_choice, undefined);
  assert.equal(formatted.temperature, 0.1);
  assert.deepEqual(formatted.messages.slice(1), regular.messages.slice(1));
  assert.doesNotMatch(JSON.stringify(requests), /Rejected plain prose|private content/);
  const format = formatted.response_format;
  assert.equal(format.type, "json_schema");
  assert.equal(format.json_schema.name, "kino_chat_answer");
  assert.equal(format.json_schema.strict, true);
  const { transactionIds, documentIds, draftItems } = format.json_schema.schema.properties;
  assert.deepEqual(new Set(transactionIds.items.enum), new Set(["t1", "t2", "t4"]));
  assert.ok(documentIds.items.enum.includes(invoice.id));
  assert.ok(!draftItems.items.properties.id.enum.includes("t3"));
  assert.deepEqual(result.privacy.requests.map(request => request.messages), requests.map(request => request.messages));
});

test("chat does not repair refused or truncated completions after a verified lookup", async (t) => {
  let replies;
  t.mock.method(globalThis, "fetch", async () => replies.shift());
  for (const choice of [
    { message: { role: "assistant", content: "A refusal.", refusal: "private" }, finish_reason: "stop" },
    { message: { role: "assistant", content: '{"answer":' }, finish_reason: "length" },
  ]) {
    replies = [
      complete({ topic: "evidence" }),
      lookupReply(inspect(["t1"])),
      Response.json({ choices: [choice] }),
      complete({ answer: "Never replayed.", transactionIds: ["t1"], documentIds: [], draftItems: [] }),
    ];
    await assert.rejects(ask("What happened with the RM 1,180 payment?", { NVIDIA_API_KEY: "synthetic-test-key" }),
      { code: "invalid_provider_response" });
    assert.equal(replies.length, 1);
  }
});

test("explicit Inkling and Nemotron Lightning use only their supported review options", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return complete({ answer: "No open rows.", transactionIds: [], documentIds: [], draftItems: [] });
  });
  const run = model => answerQuestion({ ...snapshot, rows: [] }, { ...command, mode: "review" }, {
    NVIDIA_API_KEY: "synthetic-test-key", NVIDIA_MODEL: model,
  });
  const inkling = await run(" thinkingmachines/inkling-2-small ");
  const nemotron = await run("nvidia/nemotron-3.5-lightning-30b-a3b");
  assert.equal(inkling.privacy.model, "thinkingmachines/inkling-2-small");
  assert.equal(nemotron.privacy.model, "nvidia/nemotron-3.5-lightning-30b-a3b");
  assert.equal(requests.length, 2);
  assert.equal(requests[0].model, inkling.privacy.model);
  assert.equal(requests[0].reasoning_effort, "low");
  assert.ok(!Object.hasOwn(requests[0], "chat_template_kwargs"));
  assert.equal(requests[1].model, nemotron.privacy.model);
  assert.deepEqual(requests[1].chat_template_kwargs, { enable_thinking: false });
  assert.ok(!Object.hasOwn(requests[1], "reasoning_effort"));
});

test("the provider gives Inkling three minutes and preserves both explicit Nemotron deadlines", async (t) => {
  const deadlines = [];
  t.mock.method(AbortSignal, "timeout", milliseconds => {
    deadlines.push(milliseconds);
    return new AbortController().signal;
  });
  const mock = t.mock.method(globalThis, "fetch", async () => complete({ topic: "review_help" }));
  for (const model of [undefined, "thinkingmachines/inkling-2-small",
    "nvidia/nemotron-3.5-lightning-30b-a3b", "nvidia/nemotron-3.5-super-vl-120b-a12b"]) {
    await ask("How does Kino decide which payments need review?", {
      NVIDIA_API_KEY: "synthetic-test-key", NVIDIA_MODEL: model,
    });
  }
  assert.deepEqual(deadlines, [180_000, 180_000, 90_000, 90_000]);
  assert.deepEqual((await ask("What can you do?", { NVIDIA_MODEL: "unknown-model" })).privacy, { local: true });
  assert.equal(mock.mock.callCount(), 4);
});

test("local greetings and help offer a next step for the records already in the workspace", async () => {
  const empty = { ...snapshot, rows: [] };
  const greeting = await answerQuestion(empty, { ...command, question: "Hello, Kino!" }, {});
  assert.match(greeting.answer, /^Hi! \u{1F44B} /u);
  assert.match(greeting.answer, /Upload files, then Bank statement/);
  assert.doesNotMatch(greeting.answer, /Try sample month/);
  assert.deepEqual(greeting.privacy, { local: true });

  const docs = [{ id: "d1", type: "Receipt", date: "2026-11-01", party: "Synthetic Supplier", amount: 1180 }];
  const proofFirst = await answerQuestion({ ...empty, docs }, { ...command, question: "What can you help me with?" }, {});
  assert.match(proofFirst.answer, /supporting files.*already/i);
  assert.match(proofFirst.answer, /Upload files, then Bank statement/);
  assert.match(proofFirst.answer, /^Hi! \u{1F44B} I can help/iu);
  assert.deepEqual(proofFirst.privacy, { local: true });

  const meeting = await answerQuestion(empty, { ...command, question: "Draft a meeting agenda" }, {});
  assert.match(meeting.answer, /can.t plan meetings/i);
  assert.match(meeting.answer, /show you how to import.*bank statement/i);
  assert.deepEqual(meeting.transactionIds, []);
  assert.deepEqual(meeting.documentIds, []);
});

test("upload guidance recognizes proof already saved and points to the bank statement", async (t) => {
  const docs = [{ id: "d1", type: "Receipt", date: "2026-11-01", party: "Synthetic Supplier", amount: 1180 }];
  t.mock.method(globalThis, "fetch", async () => complete({ topic: "imports" }));
  const reply = await answerQuestion({ ...snapshot, rows: [], docs }, {
    ...command, question: "I already uploaded a receipt. What should I do next?",
  }, { NVIDIA_API_KEY: "synthetic-test-key" });
  assert.match(reply.answer, /supporting files.*already/i);
  assert.match(reply.answer, /Upload files, then Bank statement/);
  assert.doesNotMatch(reply.answer, /Supporting files \/ proof/);
});

test("approved month guidance distinguishes locked imports from supporting proof and the saved request", async (t) => {
  const approved = { ...snapshot, approved: true, company: { ...company, id: "primary" } };
  let topic = "imports";
  t.mock.method(globalThis, "fetch", async () => complete({ topic }));
  const askInMonth = (question, month = approved) => answerQuestion(month, {
    ...command, companyId: "primary", question,
  }, { NVIDIA_API_KEY: "synthetic-test-key" });

  const statement = await askInMonth("How do I import the bank statement?");
  assert.match(statement.answer, /statement.*(locked|disabled)/i);
  assert.doesNotMatch(statement.answer, /Upload files, then Bank statement/);
  const sample = await askInMonth("Can I load the sample again?");
  assert.match(sample.answer, /sample.*(locked|disabled)/i);
  assert.doesNotMatch(sample.answer, /Try sample month|Reload sample month/i);
  assert.match((await askInMonth("How do I add a receipt?")).answer, /Upload files, then Supporting files \/ proof/);
  assert.doesNotMatch((await askInMonth("How do I add a receipt?", { ...approved, signed: true })).answer, /Upload files/);

  topic = "client_requests";
  assert.match((await askInMonth("How do I review the client request?")).answer, /View client request/);
});

test("a grounded follow-up opens with one greeting and preserves its facts and draft wording on retry", async (t) => {
  const sample = { ...snapshot, messages: [
    { role: "user", content: "What about the RM 1,180 payment?" },
    { role: "assistant", content: "Hi! The payment needs proof.", transactionIds: ["t1"] },
  ] };
  const body = "Party 1's RM 1,180 payment has no linked proof.\n\u{1F4CE} Could you check whether a receipt is available?";
  const draftItems = [{ id: "t1", text: "Could you send the receipt for the RM 1,180 payment?" }];
  let replies;
  t.mock.method(globalThis, "fetch", async () => replies.shift());
  const followUp = { ...command, question: "What should I ask about that payment?" };
  const env = { NVIDIA_API_KEY: "synthetic-test-key" };
  for (const prefix of [
    "", "Hello there! Hi!\n", "Hello, Mei!\nHi! ", "Hi again! ", "Hello again, Mei!\nHi again! ",
    "Hi! \u{1F44B} ", "\u{1F44B} Hello! ", "Hi \u{1F44B} ", "\u{1F44B}\u{1F3FD} Hello! ", "Hi \u{1F44B}\u{1F3FD} ",
  ]) {
    replies = [
      complete({ topic: "evidence" }),
      lookupReply(inspect(["t1"])),
      complete({ answer: prefix + body, transactionIds: ["t1"], documentIds: [], draftItems }),
    ];
    const result = await answerQuestion(sample, followUp, env);
    assert.equal(result.answer, "Hi! \u{1F44B} " + body.replace("Party 1", "Synthetic Supplier"));
    assert.deepEqual(result.draftItems, draftItems);
    assert.deepEqual(result.transactionIds, ["t1"]);
    assert.match(result.privacy.requests[1].messages[2].content, /Evidence IDs: t1/);
    assert.equal(replies.length, 0);
  }
});

test("greeting formatting preserves payment prose that happens to begin with a name", async (t) => {
  const body = "Hello Trading is listed on the receipt.";
  const replies = [
    complete({ topic: "evidence" }),
    lookupReply(inspect(["t1"])),
    complete({ answer: body, transactionIds: ["t1"], documentIds: [], draftItems: [] }),
  ];
  t.mock.method(globalThis, "fetch", async () => replies.shift());
  const result = await ask("What happened with the RM 1,180 payment?", { NVIDIA_API_KEY: "synthetic-test-key" });
  assert.equal(result.answer, "Hi! \u{1F44B} " + body);
});
