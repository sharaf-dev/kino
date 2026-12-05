import { readReviewUploadOperation } from "@/src/server/review/files";
import { reviewError, reviewJson, withReviewApi } from "@/src/server/review/guard";

type Context = { params: Promise<{ companyId: string; period: string; id: string }> };

export async function GET(request: Request, { params }: Context) {
  const selected = await params;
  return withReviewApi(request, selected, async ({ db, scope }) => {
    const result = await readReviewUploadOperation(db, scope, selected.id);
    return result.ok ? reviewJson(result.data) : reviewError(result.error);
  });
}
