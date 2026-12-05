import { readDecisionRequest, updateReviewDecision } from "@/src/server/review/decisions";
import { reviewError, reviewJson, withReviewApi } from "@/src/server/review/guard";
import { readReviewLineDetail } from "@/src/server/review/line-detail";

type Context = { params: Promise<{ companyId: string; period: string; lineId: string }> };

export async function GET(request: Request, { params }: Context) {
  const selected = await params;
  return withReviewApi(request, selected, async ({ db, scope }) => {
    const detail = await readReviewLineDetail(db, scope, selected.lineId);
    return detail ? reviewJson(detail) : reviewError({ code: "NOT_FOUND", message: "The requested transaction was not found." });
  });
}


export async function PATCH(request: Request, { params }: Context) {
  const selected = await params;
  return withReviewApi(request, selected, async ({ db, scope, accountant }) => {
    const input = readDecisionRequest(await request.json().catch(() => null));
    if (!input) return reviewError({ code: "INVALID_DECISION", message: "Supply a valid category, note or decision." });
    const result = await updateReviewDecision(
      db, scope, selected.lineId, accountant.userId, input, request.headers.get("idempotency-key") ?? "",
    );
    return result.ok ? reviewJson(result.data) : reviewError(result.error);
  });
}
