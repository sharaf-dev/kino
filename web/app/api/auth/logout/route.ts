import { NextRequest } from "next/server";
import { revokeSession, SESSION_COOKIE_NAME } from "../../../../src/server/session";
import { authError, authRedirect, isSameOrigin, sessionCookie } from "../response";

export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return authError(403, "Sign-out request rejected.");
  const token = new NextRequest(request).cookies.get(SESSION_COOKIE_NAME)?.value;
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
