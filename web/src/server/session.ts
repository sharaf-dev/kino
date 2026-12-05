import { env } from "cloudflare:workers";

export const SESSION_COOKIE_NAME = "kino_session";
export const SESSION_TTL_SECONDS = 8 * 60 * 60;

const hashFormat = /^pbkdf2-sha256\$100000\$([\da-fA-F]{32})\$([\da-fA-F]{64})$/;
const tokenFormat = /^[\da-f]{64}$/;
const passwordIterations = 100_000;
const attemptWindowMs = 5 * 60 * 1000;
const clientAttemptLimit = 5;
const totalAttemptLimit = 40;
const encoder = new TextEncoder();

type AuthResult =
  | { status: "ok"; token: string }
  | { status: "invalid" | "limited" | "unavailable" };

export type KinoSession = { userId: string; displayName: string };

function configuredAccount() {
  const { KINO_USERNAME: username, KINO_PASSWORD_HASH: passwordHash, KINO_WORKSPACE_ID: userId } = env;
  const parsed = passwordHash?.match(hashFormat);
  if (!username?.trim() || !userId?.trim() || !parsed || parsed[0] !== passwordHash) return null;

  const [, salt, digest] = parsed;
  return { username, userId, salt: salt.toLowerCase(), digest: digest.toLowerCase() };
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(value: string) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}

function credentialHash(account: NonNullable<ReturnType<typeof configuredAccount>>) {
  return sha256(JSON.stringify([account.username, account.userId, account.salt, account.digest]));
}

async function verifyPassword(password: string, salt: string, digest: string) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const saltBytes = Uint8Array.from({ length: 16 }, (_, i) => Number.parseInt(salt.slice(i * 2, i * 2 + 2), 16));
  const derived = hex(new Uint8Array(await crypto.subtle.deriveBits({
    name: "PBKDF2",
    hash: "SHA-256",
    salt: saltBytes,
    iterations: passwordIterations,
  }, key, 256)));

  let difference = 0;
  for (let i = 0; i < digest.length; i++) difference |= derived.charCodeAt(i) ^ digest.charCodeAt(i);
  return difference === 0;
}

async function reserveAttempt(db: D1Database, clientKey: string) {
  const clientHash = await sha256(clientKey);
  const windowStart = Math.floor(Date.now() / attemptWindowMs) * attemptWindowMs;
  const [, reservation] = await db.batch([
    db.prepare("DELETE FROM kino_login_attempts WHERE window_start < ?").bind(windowStart),
    // Admission and increment run in one write so concurrent requests share both quotas.
    db.prepare(`
      INSERT INTO kino_login_attempts (window_start, client_hash, attempts)
      SELECT ?1, ?2, 1
      WHERE (
        SELECT coalesce(sum(attempts), 0) FROM kino_login_attempts WHERE window_start = ?1
      ) < ?3
      ON CONFLICT (window_start, client_hash) DO UPDATE SET attempts = attempts + 1
      WHERE attempts < ?4
    `).bind(windowStart, clientHash, totalAttemptLimit, clientAttemptLimit),
  ]);
  return reservation.meta.changes === 1;
}

export async function authenticate(username: string, password: string, clientKey: string): Promise<AuthResult> {
  const account = configuredAccount();
  const db = env.DB;
  if (!account || !db) return { status: "unavailable" };

  try {
    if (!await reserveAttempt(db, clientKey)) return { status: "limited" };
    if (!password || password.length > 1024 || username.length > 1024) return { status: "invalid" };
    const validPassword = await verifyPassword(password, account.salt, account.digest);
    if (!validPassword || username !== account.username) return { status: "invalid" };

    const token = hex(crypto.getRandomValues(new Uint8Array(32)));
    const [tokenHash, accountHash] = await Promise.all([sha256(token), credentialHash(account)]);
    const now = Date.now();
    await db.batch([
      db.prepare("DELETE FROM kino_sessions WHERE expires_at <= ?").bind(now),
      db.prepare("INSERT INTO kino_sessions (token_hash, credential_hash, expires_at) VALUES (?, ?, ?)")
        .bind(tokenHash, accountHash, now + SESSION_TTL_SECONDS * 1000),
    ]);
    return { status: "ok", token };
  } catch {
    return { status: "unavailable" };
  }
}

export async function getSession(token?: string | null): Promise<KinoSession | null> {
  const account = configuredAccount();
  const db = env.DB;
  if (!account || !db || !token || !tokenFormat.test(token) || token.length !== 64) return null;

  try {
    const [tokenHash, accountHash] = await Promise.all([sha256(token), credentialHash(account)]);
    const session = await db.prepare(
      "SELECT 1 FROM kino_sessions WHERE token_hash = ? AND credential_hash = ? AND expires_at > ?",
    ).bind(tokenHash, accountHash, Date.now()).first();
    return session ? { userId: account.userId, displayName: account.username } : null;
  } catch {
    return null;
  }
}

export async function revokeSession(token?: string | null): Promise<void> {
  if (!token || !tokenFormat.test(token) || token.length !== 64) return;

  const db = env.DB;
  if (!db) throw new Error("Kino session storage is unavailable.");
  await db.prepare("DELETE FROM kino_sessions WHERE token_hash = ?").bind(await sha256(token)).run();
}
