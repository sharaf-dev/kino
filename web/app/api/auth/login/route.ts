import { authenticate, SESSION_TTL_SECONDS } from "../../../../src/server/session";
import { loginPath, workspaceReturnTo } from "../../../../src/workspace/login";
import { authError, authRedirect, isSameOrigin, sessionCookie } from "../response";

const maxFormBytes = 4096;

async function readForm(request: Request): Promise<URLSearchParams | null> {
  if (!request.body || Number(request.headers.get("content-length")) > maxFormBytes) return null;

  const reader = request.body.getReader();
  const bytes = new Uint8Array(maxFormBytes);
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (length + value.byteLength > maxFormBytes) {
        void reader.cancel().catch(() => undefined);
        return null;
      }
      bytes.set(value, length);
      length += value.byteLength;
    }
    return new URLSearchParams(new TextDecoder().decode(bytes.subarray(0, length)));
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return authError(403, "Sign-in request rejected.");
  const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/x-www-form-urlencoded") {
    return authError(415, "Sign-in form required.");
  }

  const form = await readForm(request);
  if (!form) return authError(400, "Sign-in form could not be read.");

  const returnTo = workspaceReturnTo(form.get("returnTo"));
  const [username, ...extraUsernames] = form.getAll("username");
  const [password, ...extraPasswords] = form.getAll("password");
  if (!username || !password || extraUsernames.length || extraPasswords.length) {
    return authRedirect(`${loginPath(returnTo)}&error=credentials`);
  }

  const clientKey = request.headers.get("cf-connecting-ip") || "shared";
  const result = await authenticate(username, password, clientKey).catch(() => ({ status: "unavailable" as const }));
  if (result.status !== "ok") {
    const error = result.status === "invalid" ? "credentials" : result.status;
    return authRedirect(`${loginPath(returnTo)}&error=${error}`);
  }

  const response = authRedirect(returnTo);
  response.headers.set("Set-Cookie", sessionCookie(request, result.token, SESSION_TTL_SECONDS));
  return response;
}
