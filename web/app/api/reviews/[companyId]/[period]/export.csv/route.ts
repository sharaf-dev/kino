import { exportReviewCsv } from "@/src/server/review/export";
import { reviewError, withReviewApi } from "@/src/server/review/guard";

type Context = { params: Promise<{ companyId: string; period: string }> };

export async function GET(request: Request, { params }: Context) {
  return withReviewApi(request, await params, async ({ db, scope }) => {
    const result = await exportReviewCsv(db, scope);
    return result.ok ? result.data : reviewError(result.error);
  });
}
