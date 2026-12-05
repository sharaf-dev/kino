/// <reference types="vite/client" />
/// <reference types="@cloudflare/vitest-pool-workers/types" />
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { createHash, pbkdf2Sync } from "node:crypto";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { getD1Binding } from "../../db";
import workspaceMigration from "../../drizzle/0000_workspace.sql?raw";
import loginMigration from "../../drizzle/0001_kino_login.sql?raw";
import { authenticate, getSession, revokeSession } from "./session";

const username = "accountant";
const password = "test fixture password";
const ownerId = "existing-sites-owner";
const salt = "0123456789abcdef0123456789abcdef";
const now = Date.UTC(2026, 11, 5);

function passwordHash(value: string) {
  const digest = pbkdf2Sync(value, Buffer.from(salt, "hex"), 100_000, 32, "sha256").toString("hex");
  return `pbkdf2-sha256$100000$${salt}$${digest}`;
}

async function migrate(name: string, source: string) {
  await applyD1Migrations(getD1Binding(), [{
    name,
    queries: source.split("--> statement-breakpoint").map((statement) => statement.trim()),
  }]);
}

async function signIn(clientKey = "client") {
  const result = await authenticate(username, password, clientKey);
  expect(result.status).toBe("ok");
  if (result.status !== "ok") throw new Error("Expected a session token");
  return result.token;
}

beforeAll(async () => {
  await migrate("0000_workspace.sql", workspaceMigration);
  const db = getD1Binding();
  await db.prepare(
    "INSERT INTO companies (owner_id, company_id, name, contact_name, email) VALUES (?, 'existing', 'Existing Co', 'Jo Lee', 'jo@example.test')",
  ).bind(ownerId).run();
  await db.prepare(
    "INSERT INTO workspace_selections (owner_id, company_id, period) VALUES (?, 'existing', '2026-12')",
  ).bind(ownerId).run();
  await migrate("0001_kino_login.sql", loginMigration);
});

beforeEach(() => {
  env.KINO_USERNAME = username;
  env.KINO_PASSWORD_HASH = passwordHash(password);
  env.KINO_WORKSPACE_ID = ownerId;
  vi.spyOn(Date, "now").mockReturnValue(now);
});

afterEach(async () => {
  vi.restoreAllMocks();
  const db = getD1Binding();
  await db.batch([
    db.prepare("DELETE FROM kino_sessions"),
    db.prepare("DELETE FROM kino_login_attempts"),
  ]);
});

test("stores a hashed token and resolves the configured prior D1 owner key", async () => {
  const token = await signIn();
  expect(token).toMatch(/^[a-f0-9]{64}$/);
  const session = await getSession(token);
  expect(session).toEqual({ userId: ownerId, displayName: username });

  const db = getD1Binding();
  expect(await db.prepare("SELECT token_hash FROM kino_sessions").first()).toEqual({
    token_hash: createHash("sha256").update(token).digest("hex"),
  });
  expect(await db.prepare(`
    SELECT companies.name, companies.contact_name, companies.email, workspace_selections.period
    FROM companies
    JOIN workspace_selections USING (owner_id, company_id)
    WHERE owner_id = ?
  `).bind(session?.userId).first()).toEqual({
    name: "Existing Co",
    contact_name: "Jo Lee",
    email: "jo@example.test",
    period: "2026-12",
  });
});

test("expires sessions at eight hours and revokes only the supplied session", async () => {
  const first = await signIn();
  const second = await signIn();
  expect(first).not.toBe(second);
  await revokeSession(first);
  await revokeSession(first);
  expect(await getSession(first)).toBeNull();

  const expiresAt = now + 8 * 60 * 60 * 1000;
  vi.mocked(Date.now).mockReturnValue(expiresAt - 1);
  expect(await getSession(second)).toMatchObject({ userId: ownerId });
  vi.mocked(Date.now).mockReturnValue(expiresAt);
  expect(await getSession(second)).toBeNull();
});

test("rejects sessions after username, verifier or workspace changes", async () => {
  const token = await signIn();
  env.KINO_USERNAME = "rotated";
  expect(await getSession(token)).toBeNull();
  env.KINO_USERNAME = username;
  env.KINO_WORKSPACE_ID = "other-owner";
  expect(await getSession(token)).toBeNull();
  env.KINO_WORKSPACE_ID = ownerId;
  env.KINO_PASSWORD_HASH = passwordHash("rotated test fixture");
  expect(await getSession(token)).toBeNull();
  expect(await authenticate(username, password, "client")).toEqual({ status: "invalid" });
  const rotated = await authenticate(username, "rotated test fixture", "client");
  expect(rotated.status).toBe("ok");
});

test("fails closed for missing or malformed credential settings", async () => {
  const token = await signIn();
  env.KINO_WORKSPACE_ID = undefined;
  expect(await authenticate(username, password, "client")).toEqual({ status: "unavailable" });
  expect(await getSession(token)).toBeNull();

  env.KINO_WORKSPACE_ID = ownerId;
  env.KINO_PASSWORD_HASH = env.KINO_PASSWORD_HASH?.replace("100000", "99999");
  expect(await authenticate(username, password, "client")).toEqual({ status: "unavailable" });
  expect(await getSession(token)).toBeNull();
});

test("uses the same invalid result for either wrong credential", async () => {
  expect(await authenticate("wrong", password, "client")).toEqual({ status: "invalid" });
  expect(await authenticate(username, "wrong", "client")).toEqual({ status: "invalid" });
});

test("limits concurrent attempts from one client before deriving a password hash", async () => {
  const deriveBits = vi.spyOn(crypto.subtle, "deriveBits");
  const attempts = await Promise.all(
    Array.from({ length: 9 }, () => authenticate(username, "wrong", "client")),
  );
  expect(attempts.filter(({ status }) => status === "invalid")).toHaveLength(5);
  expect(attempts.filter(({ status }) => status === "limited")).toHaveLength(4);
  expect(deriveBits).toHaveBeenCalledTimes(5);

  expect(await authenticate(username, password, "client")).toEqual({ status: "limited" });
  vi.mocked(Date.now).mockReturnValue(now + 5 * 60 * 1000);
  await signIn();
});

test("limits the total concurrent attempts across client keys", async () => {
  const attempts = await Promise.all(
    Array.from({ length: 45 }, (_, index) => authenticate(username, "", `client-${index}`)),
  );
  expect(attempts.filter(({ status }) => status === "invalid")).toHaveLength(40);
  expect(attempts.filter(({ status }) => status === "limited")).toHaveLength(5);
  expect(await authenticate(username, password, "new-client")).toEqual({ status: "limited" });
});
