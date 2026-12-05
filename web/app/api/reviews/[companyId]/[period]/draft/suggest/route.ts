import { env } from "cloudflare:workers";
import { z } from "zod";
import { boundedReviewBody } from "@/src/server/review/files";
import { reviewError, reviewJson, withReviewApi } from "@/src/server/review/guard";
import { suggestReviewDraft } from "@/src/server/review/request-suggestions";

type Context = { params: Promise<{ companyId: string; period: string }> };
const requestBody = z.object({ lineIds: z.array(z.string().min(1)) }).strict();

export async function POST(request: Request, { params }: Context) {
  return withReviewApi(request, await params, async ({ db, scope }) => {
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return reviewError({ code: "UNSUPPORTED_MEDIA_TYPE", message: "Send the request items as JSON." });
    }
    const data = requestBody.safeParse(await boundedReviewBody(request, 128 * 1024).json().catch(() => null));
    if (!data.success) return reviewError({ code: "BAD_REQUEST", message: "Choose outstanding transactions." });
    const result = await suggestReviewDraft(db, scope, data.data.lineIds, {
      apiKey: env.OPENAI_API_KEY, model: env.KINO_REVIEW_MODEL,
    });
    return result.ok ? reviewJson(result.data) : reviewError(result.error);
  });
}
