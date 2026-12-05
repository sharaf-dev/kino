import { afterEach, expect, test, vi } from "vitest";
import manifest from "../../../examples/month-end-review/manifest.json";
import { emptyReviewExample, type ReviewSnapshot, type ReviewRow, type ReviewFile } from "../../review/contract";
import { answerReviewAssistant } from "./evidence";

const scope = { ownerId: "assistant-owner-private", companyId: "primary", period: "2026-11" };
const env = { NVIDIA_API_KEY: "synthetic-test-key" };
const contact = "Confidential Contact";
const { lines, proofs } = manifest.datasets.preprocessed;
const lineId = (id: string) => "actual-" + id;
const fileId = (id: string) => "current-private-version-" + id;
const rows = lines.map(line => ({ ...line, id: lineId(line.id), party: line.description, reasons: [], decision: null })) as ReviewRow[];
const files = proofs.map(proof => ({
  fileVersionId: fileId(proof.id), kind: "proof", storage: "available", check: "completed",
  filename: proof.original.filename, reading: proof.reading, previousVersionIds: ["old-" + proof.id],
  usableForMatching: proof.eligibility.status === "eligible",
})) as ReviewFile[];
const review = { ...emptyReviewExample, company: { id: "primary", name: "Seng Hin Trading" },
  companyId: scope.companyId, revision: 4, rows, files } satisfies ReviewSnapshot;

function setup(revision = review.revision) {
  const evidence = lines.flatMap(line => [
    ...line.allocations.map(link => ({ lineId: lineId(line.id), fileVersionId: fileId(link.fileVersionId), amountSen: link.amountSen })),
    ...line.candidates.map(link => ({ lineId: lineId(line.id), fileVersionId: fileId(link.fileVersionId), amountSen: null })),
  ]);
  const values = [[{ revision, id: "primary", name: review.company.name,
    contactName: contact, email: "private@company.test", phone: "+60 123456789" }], evidence];
  const db = {
    prepare: vi.fn(() => ({ bind: (...args: unknown[]) => ({ args }) })),
    batch: vi.fn(async () => values.map(results => ({ results }))),
  };
  return db as unknown as D1Database;
}

function complete(value: unknown) {
  return Response.json({ choices: [{ finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(value) } }] });
}

afterEach(() => vi.unstubAllGlobals());

test("review uses allocational sen, candidate links, and safe aliases for the November evidence", async () => {
  const sent: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, options: RequestInit) => {
    const raw = String(options.body);
    sent.push(raw);
    const message = JSON.parse(raw).messages.at(-1).content as string;
    const { result } = JSON.parse(message.split("\n").at(-1)!);
    const first = result.rows.find((row: {date:string}) => row.date === "2026-11-17");
    const duplicate = result.rows.find((row: {date:string}) => row.date === "2026-11-18");
    const quote = result.rows.find((row: {amount:number}) => row.amount === -2400);
    expect(result.summary).toMatchObject({ totalRows: 38, totalDocuments: 48, openRows: 5 });
    expect(first.documents).toHaveLength(1);
    expect(first.linkedTotal).toBe(1180);
    expect(duplicate).toMatchObject({ documents: [], linkedTotal: 0, relatedTransactionIds: [first.id], candidateDocumentIds: first.documents });
    const partial = result.rows.find((row: {amount:number}) => row.amount === 3812.4);
    expect(partial).toMatchObject({ status: "partial", linkedTotal: 3920, absoluteDifference: 107.6,
      flags: ["Amount mismatch"] });
    expect(partial.allocations.map(({ amount }: { amount: number }) => amount)).toEqual([1800, 2120]);
    expect(result.documents.find((doc: {id:string}) => doc.id === partial.allocations[0].documentId).amount).toBe(5000);
    expect(quote.documents).toEqual([]);
    expect(quote.quotationIds).toHaveLength(1);
    expect(result.documents.find((doc: {id:string}) => doc.id === quote.quotationIds[0])).toMatchObject({ type: "Quotation", aside: true });
    return complete({ answer: first.party + " needs proof.", transactionIds: [first.id], documentIds: [],
      draftItems: result.rows.filter((row: {open:boolean}) => row.open).map((row: {id:string}) => ({ id: row.id, text: "Could you send the proof?" })) });
  }));
  const split = {
    ...review, files: review.files.map(file => file.fileVersionId === fileId("seed-proof-28")
      ? { ...file, reading: { ...file.reading!, totalSen: { value: 500000, confidence: 1 } } } : file),
  };
  const answer = await answerReviewAssistant(setup(), scope, split, [], { mode: "review" }, env);
  expect(answer.answer).toBe("Soon Lee Industrial needs proof.");
  expect(answer.transactionIds).toContain(lineId("seed-line-19"));
  expect(answer.transactionIds).toContain(lineId("seed-line-21"));
  expect(answer.documentIds).toContain(fileId("seed-proof-36"));
  expect(answer.draftItems).toHaveLength(5);
  expect(sent).toHaveLength(1);
  expect(sent[0]).not.toMatch(/assistant-owner-private|current-private-version|seed-line|Soon Lee Industrial|QT-2400|Seng Hin Trading|Confidential Contact/);
});

test("a stale review does not call the model", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  await expect(answerReviewAssistant(setup(review.revision + 1), scope, review, [], { mode: "review" }, env))
    .rejects.toMatchObject({ status: 409 });
  expect(fetch).not.toHaveBeenCalled();
});

test("follow-up citations round trip as current aliases and never send a contact or superseded version", async () => {
  const currentLine = lineId("seed-line-19");
  const currentFile = fileId("seed-proof-19");
  const bankAlias = "t" + (rows.findIndex(row => row.id === currentLine) + 1);
  const fileAlias = "d" + (files.findIndex(file => file.fileVersionId === currentFile) + 1);
  const sent: string[] = [];
  const replies = [
    complete({ topic: "evidence" }),
    Response.json({ choices: [{ finish_reason: "tool_calls", message: {
      role: "assistant", content: null, tool_calls: [{ id: "call_evidence", type: "function", function: {
        name: "inspect_evidence", arguments: JSON.stringify({
          transactionIds: [bankAlias], documentIds: [], parties: [], dates: [], amounts: [],
        }),
      } }],
    } }] }),
    complete({ answer: "One supplier invoice was linked.", transactionIds: [bankAlias], documentIds: [fileAlias], draftItems: [] }),
  ];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, options: RequestInit) => {
    sent.push(String(options.body));
    return replies.shift();
  }));
  const answer = await answerReviewAssistant(setup(), scope, review, [
    { role: "user", content: "Check the RM 1,180 payment." },
    { role: "assistant", content: "One invoice was linked to Soon Lee Industrial.", transactionIds: [currentLine, "old-line"], documentIds: [currentFile, "old-seed-proof-19"] },
  ], { mode: "chat", question: "What about that payment? Ask " + contact + " at private@company.test." }, env);
  expect(answer.transactionIds).toContain(currentLine);
  expect(answer.transactionIds).toContain(lineId("seed-line-21"));
  expect(answer.documentIds).toEqual([currentFile]);
  expect(sent[1]).toContain("Evidence IDs: " + bankAlias + ", " + fileAlias);
  expect(sent[0]).not.toContain("Evidence IDs");
  expect(sent.join(" ")).not.toMatch(/Confidential Contact|private@company|old-seed-proof|old-line|Soon Lee Industrial|current-private-version|actual-seed-line/);
  expect(answer.privacy).toMatchObject({ local: false, requests: sent.map(raw => ({ messages: JSON.parse(raw).messages })) });
});

test("main review help gives current upload formats and the signed-month file label", async () => {
  const empty = { ...review, rows: [], files: [] };
  const help = await answerReviewAssistant(setup(), scope, empty, [], { mode: "chat", question: "What can you do?" }, {});
  expect(help.answer).toMatch(/Upload files.*CIMB CSV or selectable-text PDF.*Bank statement/);
  expect(help.privacy).toEqual({ local: true });

  vi.stubGlobal("fetch", vi.fn(async () => complete({ topic: "imports" })));
  const signed = { ...review, signedAt: "2026-12-03", allowedActions: { ...review.allowedActions, upload: false } };
  const reply = await answerReviewAssistant(setup(), scope, signed, [], { mode: "chat", question: "How do I import the bank statement?" }, env);
  expect(reply.answer).toMatch(/signed off.*Inspect files/);
  expect(reply.answer).not.toContain("Upload files");
});
