import { SESSION_COOKIE_NAME } from "../../../src/server/session";

const noStore = "private, no-store";
const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function isSameOrigin(request: Request): boolean {
  return request.headers.get("origin") === new URL(request.url).origin;
}

export function authError(status: number, message: string): Response {
  return new Response(message, {
    status,
    headers: { "Cache-Control": noStore, "Content-Type": "text/plain; charset=utf-8" },
  });
}

export function authRedirect(location: string): Response {
  return new Response(null, {
    status: 303,
    headers: { "Cache-Control": noStore, Location: location },
  });
}

export function sessionCookie(request: Request, token: string, maxAge: number): string {
  const url = new URL(request.url);
  const secure = url.protocol === "http:" && loopbackHosts.has(url.hostname) ? "" : "; Secure";
  return `${SESSION_COOKIE_NAME}=${token}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Lax${secure}`;
}
