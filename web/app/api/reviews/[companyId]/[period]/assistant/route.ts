import { env } from "cloudflare:workers";
import { z } from "zod";
import { answerReviewAssistant, AssistantProviderError, workspaceRunLeaseMs } from "../../../../../../src/server/assistant/evidence";
import { readAssistantThread, runReviewAssistant } from "../../../../../../src/server/assistant/store";
import { boundedReviewBody } from "../../../../../../src/server/review/files";
import { reviewError, reviewJson, withReviewApi } from "../../../../../../src/server/review/guard";

type Context = { params: Promise<{ companyId: string; period: string }> };

const requestFields = {
  requestId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  expectedRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
};
const body = z.discriminatedUnion("mode", [
  z.object({ ...requestFields, mode: z.literal("chat"), question: z.string().trim().min(1).max(2_000) }).strict(),
  z.object({ ...requestFields, mode: z.literal("review") }).strict(),
]);

export async function GET(request: Request, { params }: Context) {
  return withReviewApi(request, await params, async ({ db, scope }) => {
    const result = await readAssistantThread(db, scope);
    return result.ok ? reviewJson(result.data) : reviewError(result.error);
  });
}

export async function POST(request: Request, { params }: Context) {
  return withReviewApi(request, await params, async ({ db, scope }) => {
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return reviewError({ code: "UNSUPPORTED_MEDIA_TYPE", message: "Send the assistant request as JSON." });
    }
    const parsed = body.safeParse(await Promise.resolve().then(() => boundedReviewBody(request, 16 * 1024).json()).catch(() => null));
    if (!parsed.success) {
      return reviewError({ code: "BAD_REQUEST", message: "Enter a valid assistant request." });
    }
    try {
      const assistantEnv = { NVIDIA_API_KEY: env.NVIDIA_API_KEY, NVIDIA_MODEL: env.NVIDIA_MODEL };
      const result = await runReviewAssistant(db, scope, parsed.data,
        (review, messages, input, signal) => answerReviewAssistant(db, scope, review, messages, input, assistantEnv, signal),
        workspaceRunLeaseMs(assistantEnv.NVIDIA_MODEL), request.signal);
      return result.ok ? reviewJson(result.data) : reviewError(result.error);
    } catch (error) {
      if (error instanceof AssistantProviderError) {
        if (error.status === 409) {
          return reviewError({ code: "STALE_REVISION", message: "This review changed. Refresh before asking again." });
        }
        if ([429, 502, 503, 504].includes(error.status)) {
          const seconds = (error as AssistantProviderError & { retryAfterSeconds?: number }).retryAfterSeconds;
          const retryAfterSeconds = typeof seconds === "number" && Number.isSafeInteger(seconds) && seconds > 0 ? seconds : undefined;
          const message = error.status === 429 ? "The assistant service is busy. Try again shortly."
            : error.status === 504 ? "The assistant timed out. Try again."
              : "The assistant could not finish this reply. Try again.";
          const response = reviewJson({
            error: { code: "SERVICE_UNAVAILABLE", message, retry: true, retryAfterSeconds },
          }, error.status);
          if (retryAfterSeconds !== undefined) response.headers.set("Retry-After", String(retryAfterSeconds));
          return response;
        }
      }
      return reviewError({ code: "SERVICE_UNAVAILABLE", message: "The assistant could not finish this reply. Try again.", retry: true });
    }
  });
}
