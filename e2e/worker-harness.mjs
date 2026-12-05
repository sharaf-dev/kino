import assert from "node:assert/strict";
import { glob, readFile, readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Miniflare, Response } from "miniflare";
import { unstable_getMiniflareWorkerOptions } from "wrangler";

export const accountant = "kino_browser_fixture";
const completed = (output) => Response.json({ status: "completed", output });
const answer = (value) => completed([{
  type: "message", role: "assistant",
  content: [{ type: "output_text", text: JSON.stringify(value) }],
}]);

export async function startWorker() {
  const config = fileURLToPath(new URL("../dist/server/wrangler.json", import.meta.url));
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
    bindings: { KINO_ACCOUNTANT_USER_ID: accountant, OPENAI_API_KEY: "synthetic-browser-key" },
    outboundService: async (request) => {
      assert.equal(request.url, "https://api.openai.com/v1/responses");
      assert.equal(request.method, "POST");
      assert.equal(request.headers.get("authorization"), "Bearer synthetic-browser-key");
      const payload = await request.json();
      assert.equal(payload.store, false);
      providerCalls.push(payload);

      if (payload.text.format.name === "kino_chat_topic") return answer({ topic: "evidence" });

      const review = payload.input.some((item) => item.role === "user" && item.content.startsWith("Review the current month."));
      const question = payload.input.findLast((item) => item.role === "user")?.content || "";
      const aboutQuotation = /\b2,?400\b/.test(question);
      const name = review ? "list_open_exceptions" : "inspect_evidence";
      const callId = `browser-${name}`;
      const toolResult = payload.input.find((item) => item.type === "function_call_output" && item.call_id === callId);
      if (!toolResult) {
        const argumentsObject = review ? {} : {
          transactionIds: [], documentIds: [], parties: [], dates: [], amounts: [aboutQuotation ? 2400 : 1180],
        };
        return completed([{ type: "function_call", call_id: callId, name, arguments: JSON.stringify(argumentsObject) }]);
      }
      const { summary, rows, documents } = JSON.parse(toolResult.output);
      if (!review && aboutQuotation) {
        const payment = rows.find((row) => Math.abs(row.amount) === 2400 && row.open && row.quotationIds.length > 0);
        const quotation = documents.find((doc) => doc.type === "Quotation" && payment?.quotationIds.includes(doc.id));
        assert.ok(payment && quotation, "The bank payment and matching quotation must come from the evidence tool.");
        const question = `Please send the final invoice or receipt for the RM 2,400 payment to ${payment.party} on ${payment.date}.`;
        return answer({
          answer: `The quotation records a proposed purchase. ${question}`,
          transactionIds: [payment.id],
          documentIds: [quotation.id],
          draftItems: [{ id: payment.id, text: question }],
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
    const directory = new URL("../drizzle/", import.meta.url);
    const migrations = (await readdir(directory)).filter((file) => file.endsWith(".sql")).sort();
    for (const file of migrations) {
      const source = await readFile(new URL(file, directory), "utf8");
      await db.batch(source.split("--> statement-breakpoint").map((sql) => sql.trim()).filter(Boolean).map((sql) => db.prepare(sql)));
    }
    return { url, providerCalls, stop: () => worker.dispose() };
  } catch (error) {
    await worker.dispose();
    throw error;
  }
}
