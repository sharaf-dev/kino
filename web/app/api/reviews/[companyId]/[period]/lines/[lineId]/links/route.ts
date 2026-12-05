import { readLinkRequest, updateReviewLinks } from "@/src/server/review/decisions";
import { reviewError, reviewJson, withReviewApi } from "@/src/server/review/guard";

type Context = { params: Promise<{ companyId: string; period: string; lineId: string }> };

export async function PUT(request: Request, { params }: Context) {
  const selected = await params;
  return withReviewApi(request, selected, async ({ db, scope }) => {
    const input = readLinkRequest(await request.json().catch(() => null));
    if (!input) return reviewError({ code: "INVALID_ALLOCATION", message: "Enter valid proof allocations." });
    const result = await updateReviewLinks(db, scope, selected.lineId, input, request.headers.get("idempotency-key") ?? "");
    return result.ok ? reviewJson(result.data) : reviewError(result.error);
  });
}
