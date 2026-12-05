import { env } from "cloudflare:workers";
import { z } from "zod";
import { cleanReviewMonth } from "@/src/server/review/clean";
import { reviewError, reviewJson, withReviewApi } from "@/src/server/review/guard";

type Context = { params: Promise<{ companyId: string; period: string }> };
const confirmation = z.object({
  confirmed: z.literal(true),
  expectedRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER - 1),
}).strict();

export async function POST(request: Request, { params }: Context) {
  return withReviewApi(request, await params, async ({ db, scope }) => {
    const input = confirmation.safeParse(await request.json().catch(() => null));
    if (!input.success) return reviewError({ code: "BAD_REQUEST", message: "Confirm the displayed month and revision before cleaning." });
    if (!env.BUCKET) return reviewError({ code: "SERVICE_UNAVAILABLE", message: "File storage is temporarily unavailable.", retry: true });
    const result = await cleanReviewMonth(db, env.BUCKET, scope, input.data.expectedRevision, request.headers.get("idempotency-key") ?? "");
    return result.ok ? reviewJson(result.data) : reviewError(result.error);
  });
}
