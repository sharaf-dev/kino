import { retryProofExtraction } from "@/src/server/review/extract-job";
import { reviewError, reviewJson, withReviewApi } from "@/src/server/review/guard";

type Context = { params: Promise<{ companyId: string; period: string; versionId: string }> };

export async function POST(request: Request, { params }: Context) {
  const selected = await params;
  return withReviewApi(request, selected, async ({ db, scope }) => {
    const result = await retryProofExtraction(db, scope, selected.versionId, request.headers.get("idempotency-key") ?? "");
    return result.ok ? reviewJson(result.data, 202) : reviewError(result.error);
  });
}
