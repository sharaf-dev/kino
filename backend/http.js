import { env } from "cloudflare:workers";
import { getChatGPTUser } from "../app/chatgpt-auth";
import { accessStatus, canMutate, privateJson, routeFailure } from "./http-policy.js";

export async function withAccountant(request, operation) {
  try {
    const user = await getChatGPTUser();
    const status = accessStatus(user, env.KINO_ACCOUNTANT_USER_ID);
    if (status === 401) return privateJson({ error: "Sign in to Kino to continue." }, status);
    if (status === 403) return privateJson({ error: "This account does not have access to Kino." }, status);
    if (request.method !== "GET" && !canMutate(request)) {
      return privateJson({ error: "This operation must originate from Kino." }, 403);
    }
    const result = await operation(env, user.userId);
    if (!(result instanceof Response)) return privateJson(result);
    const headers = new Headers(result.headers);
    headers.set("Cache-Control", "private, no-store");
    return new Response(result.body, { status: result.status, headers });
  } catch (error) {
    return routeFailure(error);
  }
}

export async function parseCommand(request) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw Object.assign(new Error("Send a JSON object."), { status: 400 });
  }
  return body;
}
