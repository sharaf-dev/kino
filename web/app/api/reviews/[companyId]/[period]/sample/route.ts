import { env } from "cloudflare:workers";
import { z } from "zod";
import { boundedReviewBody, ReviewBodyTooLarge } from "@/src/server/review/files";
import { reviewError, reviewJson, withReviewApi } from "@/src/server/review/guard";
import { loadReviewSample } from "@/src/server/review/sample";

type Context = { params: Promise<{ companyId: string; period: string }> };
const sampleInput = z.object({
  expectedRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  replaceConfirmed: z.boolean(),
}).strict();

export async function POST(request: Request, { params }: Context) {
  return withReviewApi(request, await params, async ({ db, scope }) => {
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return reviewError({ code: "UNSUPPORTED_MEDIA_TYPE", message: "Send the sample request as JSON." });
    }
    let body: unknown;
    try {
      body = await boundedReviewBody(request, 4_096).json();
    } catch (error) {
      const message = error instanceof ReviewBodyTooLarge ? "The sample request is too large." : "Enter a valid sample request.";
      return reviewError({ code: "BAD_REQUEST", message });
    }
    const input = sampleInput.safeParse(body);
    if (!input.success) return reviewError({ code: "BAD_REQUEST", message: "Supply the current revision and replacement confirmation." });
    if (!env.BUCKET) return reviewError({ code: "SERVICE_UNAVAILABLE", message: "File storage is temporarily unavailable.", retry: true });
    const result = await loadReviewSample(db, env.BUCKET, scope, input.data, request.headers.get("idempotency-key") ?? "");
    return result.ok ? reviewJson(result.data) : reviewError(result.error);
  });
}
