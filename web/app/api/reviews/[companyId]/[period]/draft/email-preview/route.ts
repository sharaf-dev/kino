import { z } from "zod";
import { boundedReviewBody } from "@/src/server/review/files";
import { reviewError, reviewJson, withReviewApi } from "@/src/server/review/guard";
import { previewReviewDraftEmail } from "@/src/server/review/drafts";

type Context = { params: Promise<{ companyId: string; period: string }> };
const requestBody = z.object({
  items: z.array(z.object({ lineId: z.string().min(1), question: z.string() }).strict()),
}).strict();

export async function POST(request: Request, { params }: Context) {
  return withReviewApi(request, await params, async ({ db, scope }) => {
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return reviewError({ code: "UNSUPPORTED_MEDIA_TYPE", message: "Send the draft as JSON." });
    }
    const parsed = requestBody.safeParse(await boundedReviewBody(request, 1024 * 1024).json().catch(() => null));
    if (!parsed.success) return reviewError({ code: "BAD_REQUEST", message: "Enter a valid draft." });
    const result = await previewReviewDraftEmail(db, scope, parsed.data.items);
    return result.ok ? reviewJson(result.data) : reviewError(result.error);
  });
}
