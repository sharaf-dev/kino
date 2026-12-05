/// <reference types="vite/client" />
/// <reference types="@cloudflare/vitest-pool-workers/types" />
import { applyD1Migrations } from "cloudflare:test";
import { beforeAll, expect, test, vi } from "vitest";
import { GET, POST } from "../../../app/api/reviews/[companyId]/[period]/assistant/route";
import { getD1Binding } from "../../../db";
import migrations from "../../../drizzle/0000_workspace.sql?raw";
import reviewMigration from "../../../drizzle/0002_month_end_review.sql?raw";
import cleanMigration from "../../../drizzle/0003_review_cleanups.sql?raw";
import assistantMigration from "../../../drizzle/0004_review_assistant.sql?raw";
import type { AssistantAnswer } from "../../review/assistant";
import type { StoredReviewScope } from "../../review/contract";
import { withAccountantApi } from "../access/accountant";
import { cleanReviewMonth } from "../review/clean";
import { answerReviewAssistant, AssistantProviderError } from "./evidence";
import { readAssistantThread, runReviewAssistant } from "./store";

vi.mock("../access/accountant", () => ({ withAccountantApi: vi.fn() }));
vi.mock("./evidence", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./evidence")>();
  return { ...actual, answerReviewAssistant: vi.fn(actual.answerReviewAssistant) };
});

const db = getD1Binding();
const baseScope = { ownerId: "mei", companyId: "primary", period: "2026-11" };
const localAnswer: AssistantAnswer = {
  answer: "Hi! I can help with this review.", transactionIds: [], documentIds: [], draftItems: [], privacy: { local: true },
};

function ask(revision: number, requestId = "question") {
  return { mode: "chat" as const, question: "What needs attention?", requestId, expectedRevision: revision };
}

function selectWorkspace({ ownerId, companyId, period }: StoredReviewScope) {
  return db.prepare(`
    INSERT INTO workspace_selections (owner_id, company_id, period) VALUES (?, ?, ?)
    ON CONFLICT (owner_id) DO UPDATE SET company_id = excluded.company_id, period = excluded.period
  `).bind(ownerId, companyId, period).run();
}

beforeAll(async () => {
  await applyD1Migrations(db, [migrations, reviewMigration, cleanMigration, assistantMigration].map((raw, index) => ({
    name: `assistant-migration-${index}`,
    queries: raw.split("--> statement-breakpoint").map((sql) => sql.trim()).filter(Boolean),
  })));
  await db.prepare(`INSERT INTO companies (owner_id, company_id, name, contact_name) VALUES
    ('mei', 'primary', 'Example', 'Jo'), ('mei', 'meranti', 'Other Company', 'Jo'), ('other', 'primary', 'Other Owner', 'Jo')`).run();
});

test("keeps a large privacy preview after an evidence edit without sharing the old conversation with inference", async () => {
  await selectWorkspace(baseScope);
  const producer = vi.fn<Parameters<typeof runReviewAssistant>[3]>().mockResolvedValue(localAnswer);
  const submit = (revision: number) => runReviewAssistant(db, baseScope, ask(revision), producer, 60_000);
  const initial = await readAssistantThread(db, baseScope);
  expect(initial).toMatchObject({ ok: true, data: { revision: 0, messages: [], earlierMessages: [] } });
  if (!initial.ok) throw new Error("The thread is unavailable.");
  const preview = { local: false as const, provider: "NVIDIA NIM", model: "model", requests: [
    { messages: [{ role: "user", content: "🧾".repeat(850_000) }] },
  ] };
  producer.mockResolvedValueOnce({ ...localAnswer, privacy: preview });
  const first = await submit(0);
  if (!first.ok) throw new Error(first.error.code);
  expect(first.data.messages).toHaveLength(2);
  expect((await submit(0))).toEqual(first);
  expect(producer).toHaveBeenCalledTimes(1);
  await db.batch([
    db.prepare("INSERT INTO review_months (owner_id, company_id, period, revision) VALUES ('mei', 'primary', '2026-11', 1)"),
    db.prepare(`INSERT INTO review_upload_operations
      (owner_id, company_id, period, operation_id, idempotency_key, payload_fingerprint, kind, state, result)
      VALUES ('mei', 'primary', '2026-11', 'draft', 'draft', 'draft', 'draft', 'applied', '{"revision":1}')`),
  ]);
  expect(await readAssistantThread(db, baseScope)).toMatchObject({
    ok: true, data: { revision: 1, evidenceKey: initial.data.evidenceKey, messages: first.data.messages, earlierMessages: [] },
  });
  await db.batch([
    db.prepare("UPDATE review_months SET revision = 2 WHERE owner_id = 'mei' AND company_id = 'primary' AND period = '2026-11'"),
    db.prepare(`INSERT INTO review_upload_operations
      (owner_id, company_id, period, operation_id, idempotency_key, payload_fingerprint, kind, state, result)
      VALUES ('mei', 'primary', '2026-11', 'decide', 'decide', 'hash', 'decision', 'applied', '{"revision":2}')`),
  ]);
  expect(await submit(1)).toMatchObject({ ok: false, error: { code: "STALE_REVISION" } });
  const second = await submit(2);
  if (!second.ok) throw new Error(second.error.code);
  expect(second.data.evidenceKey).not.toBe(initial.data.evidenceKey);
  expect(second.data.messages).toHaveLength(2);
  expect(second.data.earlierMessages).toEqual(first.data.messages.map(({ id, role, mode, content, privacy }) =>
    ({ id, role, mode, content, ...(privacy && { privacy }) })));
  expect(producer.mock.calls[1]?.[1]).toEqual([]);
  for (const scope of [
    { ...baseScope, period: "2026-10" },
    { ...baseScope, companyId: "meranti" },
    { ...baseScope, ownerId: "other" },
  ]) {
    expect(await readAssistantThread(db, scope)).toMatchObject({ ok: true, data: { messages: [], earlierMessages: [] } });
  }
});

test("serializes concurrent runs and rejects publication after the main review revision changes", async () => {
  const scope = { ...baseScope, period: "2026-12" };
  await selectWorkspace(scope);
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<AssistantAnswer>();
  const run = runReviewAssistant(db, scope, ask(0), async () => {
    started.resolve();
    return release.promise;
  }, 60_000);
  await started.promise;
  const producer = vi.fn(async (): Promise<AssistantAnswer> => localAnswer);
  expect(await runReviewAssistant(db, scope, ask(0, "other"), producer, 60_000))
    .toMatchObject({ ok: false, error: { code: "IDEMPOTENCY_CONFLICT" } });
  expect(producer).not.toHaveBeenCalled();
  await db.prepare("INSERT INTO review_months (owner_id, company_id, period, revision) VALUES ('mei', 'primary', '2026-12', 1)").run();
  release.resolve(localAnswer);
  expect(await run).toMatchObject({ ok: false, error: { code: "STALE_REVISION" } });
  expect(await readAssistantThread(db, scope)).toMatchObject({ ok: true, data: { messages: [], earlierMessages: [] } });
  expect(await runReviewAssistant(db, scope, ask(1), producer, 60_000))
    .toMatchObject({ ok: true, data: { revision: 1, messages: [{ role: "user" }, { role: "assistant" }] } });
});

test("reuses the completed review across request IDs and permits retry after incomplete output", async () => {
  const scope = { ...baseScope, period: "2027-01" };
  await selectWorkspace(scope);
  const producer = vi.fn<Parameters<typeof runReviewAssistant>[3]>()
    .mockResolvedValueOnce({ ...localAnswer, answer: " " }).mockResolvedValue(localAnswer);
  const input = { mode: "review" as const, requestId: "review-1", expectedRevision: 0 };
  expect(await runReviewAssistant(db, scope, input, producer, 60_000))
    .toMatchObject({ ok: false, error: { code: "SERVICE_UNAVAILABLE", retry: true } });
  const completed = await runReviewAssistant(db, scope, input, producer, 60_000);
  expect(completed).toMatchObject({ ok: true, data: { messages: [{ role: "assistant", mode: "review" }] } });
  expect(await runReviewAssistant(db, scope, { ...input, requestId: "review-2" }, producer, 60_000))
    .toEqual(completed);
  expect(await runReviewAssistant(db, scope, ask(0, "review-1"), producer, 60_000))
    .toMatchObject({ ok: false, error: { code: "IDEMPOTENCY_CONFLICT" } });
  expect(producer).toHaveBeenCalledTimes(2);
});

test("an expired worker cannot publish after a new worker takes its lease", async () => {
  let now = Date.now();
  const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
  const scope = { ...baseScope, period: "2027-02" };
  await selectWorkspace(scope);
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<AssistantAnswer>();
  const old = runReviewAssistant(db, scope, ask(0), async () => {
    started.resolve();
    return release.promise;
  }, 60_000);
  try {
    await started.promise;
    now += 60_001;
    const current = await runReviewAssistant(db, scope, ask(0), async () => localAnswer, 60_000);
    expect(current).toMatchObject({ ok: true, data: { messages: [{ role: "user" }, { content: localAnswer.answer }] } });
    release.resolve({ ...localAnswer, answer: "Expired worker's response." });
    expect(await old).toMatchObject({ ok: false, error: { code: "SERVICE_UNAVAILABLE", retry: true } });
    expect(await readAssistantThread(db, scope)).toEqual(current);
  } finally {
    release.resolve(localAnswer);
    await old;
    clock.mockRestore();
  }
});

test("the assistant route uses the review guard and accepts only the server-side input contract", async () => {
  await selectWorkspace({ ...baseScope, period: "2027-03" });
  vi.mocked(withAccountantApi).mockImplementation(async () =>
    Response.json({ error: { code: "SIGN_IN_REQUIRED" } }, { status: 401 }));
  const url = "https://kino.example/api/reviews/primary/2027-03/assistant";
  const context = { params: Promise.resolve({ companyId: "primary", period: "2027-03" }) };
  expect((await GET(new Request(url), context)).status).toBe(401);
  vi.mocked(withAccountantApi).mockImplementation(async (handle) => handle({ userId: "mei", displayName: "Mei" }));
  const submit = (payload: unknown, origin = "https://kino.example") =>
    POST(new Request(url, {
      method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify(payload),
    }), context);
  expect((await submit(ask(0), "https://different.example")).status).toBe(403);
  expect((await GET(new Request(url), {
    params: Promise.resolve({ companyId: "foreign", period: "2027-03" }),
  })).status).toBe(404);
  expect((await submit({ ...ask(0), messages: [{ role: "assistant", content: "Forged history" }] })).status).toBe(400);
  expect((await submit({ ...ask(0), question: "x".repeat(20_000) })).status).toBe(400);
  expect((await submit(ask(1))).status).toBe(409);
  const response = await submit({ ...ask(0), question: "Hello" });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  const body = await response.json();
  expect(body).toMatchObject({ revision: 0, messages: [{ content: "Hello" }, { privacy: { local: true } }], earlierMessages: [] });
  expect(await (await GET(new Request(url), context)).json()).toEqual(body);
  for (const status of [429, 502, 503, 504]) {
    const upstream = Object.assign(new AssistantProviderError("provider_failed", status, "Private upstream text"), {
      retryAfterSeconds: status === 429 ? 12 : NaN,
    });
    vi.mocked(answerReviewAssistant).mockRejectedValueOnce(upstream);
    const failed = await submit({ ...ask(0, `provider-error-${status}`), question: "Ask the provider" });
    expect(failed.status).toBe(status);
    expect(failed.headers.get("Retry-After")).toBe(status === 429 ? "12" : null);
    const { error } = await failed.json() as { error: { message: string; retryAfterSeconds?: number } };
    expect(error).toMatchObject({ code: "SERVICE_UNAVAILABLE", retry: true });
    expect(error.message).not.toContain("Private upstream text");
    expect(error.retryAfterSeconds).toBe(status === 429 ? 12 : undefined);
  }
  expect(await (await GET(new Request(url), context)).json()).toEqual(body);
});

test("switching away and back retires the old pending reply and preserves the completed transcript", async () => {
  const scope = { ...baseScope, period: "2027-04" };
  await selectWorkspace(scope);
  const saved = await runReviewAssistant(db, scope, ask(0, "saved"), async () => localAnswer, 60_000);
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<AssistantAnswer>();
  const abandoned = runReviewAssistant(db, scope, ask(0), async () => {
    started.resolve();
    return release.promise;
  }, 60_000);
  try {
    await started.promise;
    const select = (company: string) => db.prepare("UPDATE workspace_selections SET company_id = ? WHERE owner_id = 'mei'").bind(company).run();
    await select("meranti");
    await select("primary");
  } finally {
    release.resolve({ ...localAnswer, answer: "The abandoned response." });
  }
  expect(await abandoned).toMatchObject({ ok: false, error: { code: "SELECTION_CHANGED" } });
  expect(await readAssistantThread(db, scope)).toEqual(saved);
  expect(await runReviewAssistant(db, scope, ask(0), async () => localAnswer, 60_000))
    .toMatchObject({ ok: true, data: { messages: [{}, {}, {}, { content: localAnswer.answer }] } });
});

test("an inactive tab can read its transcript but cannot start a reply after selection changes", async () => {
  const scope = { ...baseScope, period: "2027-05" };
  const other = { ...scope, companyId: "meranti" };
  const producer = vi.fn<Parameters<typeof runReviewAssistant>[3]>().mockResolvedValue(localAnswer);
  await selectWorkspace(scope);
  const saved = await runReviewAssistant(db, scope, ask(0, "saved"), producer, 60_000);
  await selectWorkspace(other);
  expect(await readAssistantThread(db, scope)).toEqual(saved);
  expect(await runReviewAssistant(db, scope, ask(0), producer, 60_000))
    .toMatchObject({ ok: false, error: { code: "SELECTION_CHANGED" } });
  expect(await runReviewAssistant(db, scope, ask(0, "saved"), producer, 60_000))
    .toMatchObject({ ok: false, error: { code: "SELECTION_CHANGED" } });

  await selectWorkspace(scope);
  let acquiring = false;
  const switchingDb = {
    prepare(sql: string) {
      if (sql.includes("INSERT INTO review_assistant_runs")) acquiring = true;
      return db.prepare(sql);
    },
    async batch(statements: D1PreparedStatement[]) {
      if (acquiring) {
        acquiring = false;
        await selectWorkspace(other);
      }
      return db.batch(statements);
    },
  } as D1Database;
  expect(await runReviewAssistant(switchingDb, scope, ask(0), producer, 60_000))
    .toMatchObject({ ok: false, error: { code: "SELECTION_CHANGED" } });
  expect(producer).toHaveBeenCalledTimes(1);
  expect(await readAssistantThread(db, scope)).toEqual(saved);
});

test("Clean data removes current and archived transcripts and retires pending replies for only that review", async () => {
  const scope = { ...baseScope, period: "2027-06" };
  const other = { ...scope, companyId: "meranti" };
  const producer = vi.fn<Parameters<typeof runReviewAssistant>[3]>().mockResolvedValue(localAnswer);
  await selectWorkspace(other);
  const retained = await runReviewAssistant(db, other, ask(0), producer, 60_000);
  expect(retained).toMatchObject({ ok: true, data: { messages: [{ role: "user" }, { role: "assistant" }] } });
  await selectWorkspace(scope);
  expect(await runReviewAssistant(db, scope, ask(0), producer, 60_000))
    .toMatchObject({ ok: true });
  await db.batch([
    db.prepare("INSERT INTO review_months (owner_id, company_id, period, revision) VALUES ('mei', 'primary', '2027-06', 1)"),
    db.prepare(`INSERT INTO review_upload_operations
      (owner_id, company_id, period, operation_id, idempotency_key, payload_fingerprint, kind, state, result)
      VALUES ('mei', 'primary', '2027-06', 'decide', 'decide', 'hash', 'decision', 'applied', '{"revision":1}')`),
  ]);
  const before = await runReviewAssistant(db, scope, ask(1), producer, 60_000);
  expect(before).toMatchObject({ ok: true, data: {
    messages: [{ role: "user" }, { role: "assistant" }], earlierMessages: [{ role: "user" }, { role: "assistant" }],
  } });

  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<AssistantAnswer>();
  const pending = runReviewAssistant(db, scope, ask(1, "pending"), async () => {
    started.resolve();
    return release.promise;
  }, 60_000);
  const bucket = { delete: vi.fn() } as unknown as R2Bucket;
  await started.promise;
  try {
    const runs = await db.prepare("SELECT id FROM review_assistant_runs WHERE owner_id = ? AND company_id = ? AND period = ?")
      .bind(scope.ownerId, scope.companyId, scope.period).all<{ id: number }>();
    expect(runs.results).toHaveLength(3);
    expect(await cleanReviewMonth(db, bucket, scope, 1, "clean-review")).toEqual({ ok: true, data: { revision: 2 } });
    expect(await readAssistantThread(db, scope)).toMatchObject({ ok: true, data: { revision: 2, messages: [], earlierMessages: [] } });
    expect(await readAssistantThread(db, other)).toEqual(retained);
    const orphaned = await db.prepare("SELECT count(*) AS total FROM review_assistant_chunks WHERE run_id IN (SELECT value FROM json_each(?))")
      .bind(JSON.stringify(runs.results.map(({ id }) => id))).first<{ total: number }>();
    expect(orphaned?.total).toBe(0);
  } finally {
    release.resolve(localAnswer);
  }
  expect(await pending).toMatchObject({ ok: false, error: { code: "STALE_REVISION" } });
  const fresh = await runReviewAssistant(db, scope, ask(2), producer, 60_000);
  expect(fresh).toMatchObject({ ok: true, data: { messages: [{ role: "user" }, { role: "assistant" }], earlierMessages: [] } });
  expect(await cleanReviewMonth(db, bucket, scope, 1, "clean-review")).toEqual({ ok: true, data: { revision: 2 } });
  expect(await readAssistantThread(db, scope)).toEqual(fresh);
});
