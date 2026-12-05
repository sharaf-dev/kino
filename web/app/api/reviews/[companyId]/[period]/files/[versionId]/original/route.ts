import { env } from "cloudflare:workers";
import { downloadReviewOriginal } from "@/src/server/review/files";
import { reviewError, withReviewApi } from "@/src/server/review/guard";

type Context = { params: Promise<{ companyId: string; period: string; versionId: string }> };

export async function GET(request: Request, { params }: Context) {
  const selected = await params;
  return withReviewApi(request, selected, async ({ db, scope }) => {
    if (!env.BUCKET) return reviewError({ code: "SERVICE_UNAVAILABLE", message: "File storage is temporarily unavailable.", retry: true });
    const result = await downloadReviewOriginal(db, env.BUCKET, scope, selected.versionId);
    return result.ok ? result.data : reviewError(result.error);
  });
}
