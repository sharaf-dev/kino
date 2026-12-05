import { reviewError, reviewJson, withReviewApi } from "@/src/server/review/guard";
import { readReviewSnapshot } from "@/src/server/review/snapshot";

type Context = { params: Promise<{ companyId: string; period: string }> };

export async function GET(request: Request, { params }: Context) {
  return withReviewApi(request, await params, async ({ db, scope }) => {
    const snapshot = await readReviewSnapshot(db, scope);
    return snapshot ? reviewJson(snapshot) : reviewError({ code: "NOT_FOUND", message: "The requested review was not found." });
  });
}
