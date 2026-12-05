import assert from "node:assert/strict";
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { glob, readFile, readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Miniflare, Response } from "miniflare";
import { unstable_getMiniflareWorkerOptions } from "wrangler";

export const accountant = "kino_browser_fixture";
export const model = "thinkingmachines/inkling-2-small";
const answer = (value) => Response.json({
  choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(value) } }],
});

const inspectCall = (amount) => ({
  id: `browser-inspect-${amount}`,
  type: "function",
  function: {
    name: "inspect_evidence",
    arguments: JSON.stringify({ transactionIds: [], documentIds: [], parties: [], dates: [], amounts: [amount] }),
  },
});

function checkTools(tools) {
  assert.equal(tools.length, 3);
  assert.deepEqual(tools.map((tool) => tool.function.name).sort(), ["inspect_evidence", "list_open_exceptions", "workspace_summary"]);
  for (const { type, function: fn } of tools) {
    assert.equal(type, "function");
    assert.equal(fn.strict, true);
    assert.equal(fn.parameters.type, "object");
    assert.equal(fn.parameters.additionalProperties, false);
    const filters = fn.name === "inspect_evidence" ? ["amounts", "dates", "documentIds", "parties", "transactionIds"] : [];
    assert.deepEqual(Object.keys(fn.parameters.properties).sort(), filters);
    assert.deepEqual([...fn.parameters.required].sort(), filters);
    for (const name of filters) {
      const field = fn.parameters.properties[name];
      assert.equal(field.type, "array");
      assert.equal(field.items.type, name === "amounts" ? "number" : "string");
    }
  }
}

function checkResponseSchema(format, name, fields) {
  assert.equal(format.type, "json_schema");
  const { json_schema: definition } = format;
  assert.equal(definition.name, name);
  assert.equal(definition.strict, true);
  const { schema } = definition;
  assert.equal(schema.type, "object");
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual([...schema.required].sort(), fields);
  assert.deepEqual(Object.keys(schema.properties).sort(), fields);
  return schema.properties;
}

function checkIds(field, records) {
  assert.equal(field.type, "array");
  assert.equal(field.items.type, "string");
  if (records.length) {
    assert.deepEqual([...field.items.enum].sort(), records.map(({ id }) => id).sort());
  } else {
    assert.equal(field.maxItems, 0);
  }
}

export async function startWorker({ integrated = false, live = false } = {}) {
  const project = new URL(integrated ? "../web/" : "../", import.meta.url);
  const config = fileURLToPath(new URL("dist/server/wrangler.json", project));
  const password = randomBytes(24).toString("base64url");
  const salt = randomBytes(16);
  const verifier = ["pbkdf2-sha256", "100000", salt.toString("hex"), pbkdf2Sync(password, salt, 100_000, 32, "sha256").toString("hex")].join("$");
  if (live && !process.env.NVIDIA_API_KEY) throw new Error("Set NVIDIA_API_KEY for live verification.");
  const { workerOptions, main } = await unstable_getMiniflareWorkerOptions(config);
  const modulesRoot = dirname(main);
  const modules = [{ type: "ESModule", path: main }];
  for await (const file of glob("**/*.{js,mjs}", { cwd: modulesRoot })) {
    const path = resolve(modulesRoot, file);
    if (path !== main) modules.push({ type: "ESModule", path });
  }
  const providerCalls = [];
  const worker = new Miniflare({
    ...workerOptions,
    host: "127.0.0.1",
    port: 0,
    modules,
    modulesRoot,
    bindings: {
      ...(integrated ? { KINO_USERNAME: accountant, KINO_PASSWORD_HASH: verifier, KINO_WORKSPACE_ID: accountant } : { KINO_ACCOUNTANT_USER_ID: accountant }),
      NVIDIA_API_KEY: live ? process.env.NVIDIA_API_KEY : "synthetic-browser-key",
    },
    outboundService: async (request) => {
      if (live) {
        const url = new URL(request.url);
        assert.ok(url.href === "https://integrate.api.nvidia.com/v1/chat/completions" ||
          (url.origin === "https://api.nvcf.nvidia.com" && /^\/v2\/nvcf\/exec\/status\/[a-f0-9-]+$/i.test(url.pathname)));
        return fetch(request.url, { method: request.method, headers: request.headers, redirect: "error",
          body: request.method === "POST" ? await request.arrayBuffer() : undefined });
      }
      assert.equal(request.url, "https://integrate.api.nvidia.com/v1/chat/completions");
      assert.equal(request.method, "POST");
      assert.equal(request.headers.get("authorization"), "Bearer synthetic-browser-key");
      assert.match(request.headers.get("content-type"), /^application\/json\b/);
      const payload = await request.json();
      const fields = ["max_tokens", "messages", "model", "reasoning_effort", "stream", "temperature"];
      if (payload.tools) fields.push("tool_choice", "tools");
      else fields.push("response_format");
      assert.deepEqual(Object.keys(payload).sort(), fields.sort());
      assert.equal(payload.temperature, 0.1);
      assert.equal(payload.model, model);
      assert.equal(payload.stream, false);
      assert.equal(payload.reasoning_effort, "low");
      assert.ok(Number.isInteger(payload.max_tokens) && payload.max_tokens > 0 && payload.max_tokens <= 8192);
      const { messages } = payload;
      assert.equal(messages[0]?.role, "system");
      for (const message of messages) {
        if (message.role === "tool") {
          assert.deepEqual(Object.keys(message).sort(), ["content", "role", "tool_call_id"]);
          assert.equal(typeof message.tool_call_id, "string");
        } else if (message.tool_calls) {
          assert.equal(message.role, "assistant");
          assert.deepEqual(Object.keys(message).sort(), ["content", "role", "tool_calls"]);
          assert.equal(message.content, null);
          continue;
        } else {
          assert.deepEqual(Object.keys(message).sort(), ["content", "role"]);
          assert.ok(["system", "user", "assistant"].includes(message.role));
        }
        assert.equal(typeof message.content, "string");
      }
      providerCalls.push(payload);

      if (messages[0].content.includes("kino_chat_topic")) {
        assert.equal(payload.tools, undefined);
        assert.deepEqual(messages.map((message) => message.role), ["system", "user"]);
        const { topic } = checkResponseSchema(payload.response_format, "kino_chat_topic", ["topic"]);
        assert.equal(topic.type, "string");
        assert.deepEqual([...topic.enum].sort(), [
          "capabilities", "client_requests", "company", "evidence", "imports", "meetings", "outside_scope", "privacy", "review_help",
        ]);
        return answer({ topic: "evidence" });
      }

      const question = messages.findLast((message) => message.role === "user")?.content || "";
      const review = question.startsWith("Review the current month");
      const amount = /\b2,?400\b/.test(question) ? 2400 : 1180;
      const call = inspectCall(amount);
      const lastMessage = messages.at(-1);
      if (review) {
        assert.equal(payload.tools, undefined);
        assert.deepEqual(messages.map((message) => message.role), ["system", "user"]);
      } else {
        checkTools(payload.tools);
        assert.match(question, /\b(?:1,?180|2,?400)\b/);
        if (lastMessage.role !== "tool") {
          assert.equal(payload.tool_choice, "required");
          return Response.json({
            choices: [{ index: 0, finish_reason: "tool_calls", message: { role: "assistant", content: null, tool_calls: [call] } }],
          });
        }
        assert.equal(payload.tool_choice, "auto");
        assert.equal(lastMessage.tool_call_id, call.id);
        const assistant = messages.at(-2);
        assert.equal(assistant.role, "assistant");
        assert.equal(assistant.tool_calls.length, 1);
        assert.equal(assistant.tool_calls[0].id, call.id);
        assert.equal(assistant.tool_calls[0].type, call.type);
        assert.equal(assistant.tool_calls[0].function.name, call.function.name);
        assert.deepEqual(JSON.parse(assistant.tool_calls[0].function.arguments), JSON.parse(call.function.arguments));
      }
      const lookup = JSON.parse(review ? question.split("\n").at(-1) : lastMessage.content);
      assert.equal(lookup.tool, review ? "list_open_exceptions" : "inspect_evidence");
      const { summary, rows, documents } = lookup.result;
      if (review) {
        const schema = checkResponseSchema(payload.response_format, "kino_review", ["answer", "documentIds", "draftItems", "transactionIds"]);
        assert.equal(schema.answer.type, "string");
        checkIds(schema.transactionIds, rows);
        checkIds(schema.documentIds, documents);
        assert.equal(schema.draftItems.type, "array");
        const openIds = rows.filter((row) => row.open).map((row) => row.id).sort();
        assert.equal(schema.draftItems.minItems, openIds.length);
        assert.equal(schema.draftItems.maxItems, openIds.length);
        const draft = schema.draftItems.items;
        assert.equal(draft.type, "object");
        assert.equal(draft.additionalProperties, false);
        assert.deepEqual([...draft.required].sort(), ["id", "text"]);
        assert.equal(draft.properties.id.type, "string");
        assert.equal(draft.properties.text.type, "string");
        if (openIds.length) assert.deepEqual([...draft.properties.id.enum].sort(), openIds);
      }
      if (!review && amount === 2400) {
        const payment = rows.find((row) => Math.abs(row.amount) === amount && row.open && row.quotationIds.length > 0);
        const quotation = documents.find((doc) => doc.type === "Quotation" && payment?.quotationIds.includes(doc.id));
        assert.ok(payment && quotation, "The bank payment and matching quotation must come from the evidence tool.");
        const draft = `Please send the final invoice or receipt for the RM 2,400 payment to ${payment.party} on ${payment.date}.`;
        return answer({
          answer: `The quotation records a proposed purchase. ${draft}`,
          transactionIds: [payment.id],
          documentIds: [quotation.id],
          draftItems: [{ id: payment.id, text: draft }],
        });
      }
      const drafts = review ? rows.filter((row) => row.open) : [];
      const duplicateRows = rows.filter((row) => row.flags.includes("Possible duplicate"));
      const duplicateParty = duplicateRows[0]?.party;
      const flags = review ? Object.keys(summary.openFlagCounts).join(", ") : "";
      return answer({
        answer: review
          ? `${summary.totalRows} transactions, ${summary.totalDocuments} documents, ${summary.openRows} open rows. ${flags}.`
          : `${duplicateParty} has two RM 1,180 payments on ${duplicateRows.map((row) => row.date).join(" and ")} but one supplier invoice. Were these separate purchases?`,
        transactionIds: (review ? rows : duplicateRows).map((row) => row.id),
        documentIds: documents.map((doc) => doc.id),
        draftItems: drafts.map((row) => ({
          id: row.id,
          text: `Please provide supporting proof for ${row.party}, RM ${Math.abs(row.amount)} on ${row.date}.`,
        })),
      });
    },
  });

  try {
    const url = await worker.ready;
    const db = await worker.getD1Database("DB");
    const directory = new URL("drizzle/", project);
    const migrations = (await readdir(directory)).filter((file) => file.endsWith(".sql")).sort();
    for (const file of migrations) {
      const source = await readFile(new URL(file, directory), "utf8");
      await db.batch(source.split("--> statement-breakpoint").map((sql) => sql.trim()).filter(Boolean).map((sql) => db.prepare(sql)));
    }
    return { url, password, providerCalls, stop: () => worker.dispose() };
  } catch (error) {
    await worker.dispose();
    throw error;
  }
}
