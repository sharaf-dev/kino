import { env } from "cloudflare:workers";
import {
  boundedReviewBody, collectAbandonedReviewUploads, readBatchRequest, reserveReviewBatch, ReviewBodyTooLarge,
} from "@/src/server/review/files";
import { reviewError, reviewJson, withReviewApi } from "@/src/server/review/guard";

type Context = { params: Promise<{ companyId: string; period: string }> };

export async function POST(request: Request, { params }: Context) {
  return withReviewApi(request, await params, async ({ db, scope }) => {
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return reviewError({ code: "UNSUPPORTED_MEDIA_TYPE", message: "Send the upload batch as JSON." });
    }
    let body: unknown;
    try {
      body = await boundedReviewBody(request, 128 * 1024).json();
    } catch (error) {
      if (error instanceof ReviewBodyTooLarge) {
        return reviewJson({ error: { code: "BAD_REQUEST", message: "Upload batch metadata exceeds 128 KiB." } }, 413);
      }
      return reviewError({ code: "BAD_REQUEST", message: "Enter a valid upload batch." });
    }
    const input = readBatchRequest(body);
    if (!input) return reviewError({ code: "BAD_REQUEST", message: "Enter a valid upload batch." });
    const reserved = await reserveReviewBatch(db, scope, input, request.headers.get("idempotency-key") ?? undefined);
    if (!reserved.ok) return reviewError(reserved.error);
    if (env.BUCKET) await collectAbandonedReviewUploads(db, env.BUCKET, scope).catch(() => undefined);
    return reviewJson({ batchId: reserved.data.batchId, items: reserved.data.items }, 201);
  });
}
