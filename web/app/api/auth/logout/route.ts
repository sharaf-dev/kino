import { revokeSession, SESSION_COOKIE_NAME } from "../../../../src/server/session";
import { authError, authRedirect, isSameOrigin, sessionCookie } from "../response";

const sessionCookiePrefix = `${SESSION_COOKIE_NAME}=`;

export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return authError(403, "Sign-out request rejected.");
  const cookie = request.headers.get("cookie")?.split(";").map((part) => part.trim())
    .findLast((part) => part.startsWith(sessionCookiePrefix));
  const token = cookie?.slice(sessionCookiePrefix.length);
  if (token) {
    try {
      await revokeSession(token);
    } catch {
      return authError(503, "Could not sign out. Please try again.");
    }
  }

  const response = authRedirect("/login");
  response.headers.set("Set-Cookie", sessionCookie(request, "", 0));
  return response;
}
