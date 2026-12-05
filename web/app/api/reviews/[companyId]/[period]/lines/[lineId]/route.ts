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
