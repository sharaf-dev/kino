import { reviewError, reviewJson, withReviewApi } from "@/src/server/review/guard";
import { readSignOffRequest, signOffReview } from "@/src/server/review/sign-off";

type Context = { params: Promise<{ companyId: string; period: string }> };

export async function POST(request: Request, { params }: Context) {
  return withReviewApi(request, await params, async ({ db, scope, accountant }) => {
    const input = readSignOffRequest(await request.json().catch(() => null));
    if (!input) return reviewError({ code: "BAD_REQUEST", message: "Confirm the displayed review revision." });
    const result = await signOffReview(db, scope, accountant.userId, input, request.headers.get("idempotency-key") ?? "");
    return result.ok ? reviewJson(result.data) : reviewError(result.error);
  });
}
