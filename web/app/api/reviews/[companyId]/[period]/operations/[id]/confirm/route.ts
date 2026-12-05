import { env } from "cloudflare:workers";
import { boundedReviewBody } from "@/src/server/review/files";
import { reviewError, reviewJson, withReviewApi } from "@/src/server/review/guard";
import { changeStatementOperation } from "@/src/server/review/statement-job";

type Context = { params: Promise<{ companyId: string; period: string; id: string }> };

export async function POST(request: Request, { params }: Context) {
  const selected = await params;
  return withReviewApi(request, selected, async ({ db, scope }) => {
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return reviewError({ code: "UNSUPPORTED_MEDIA_TYPE", message: "Send the expected revision as JSON." });
    }
    const body = await Promise.resolve()
      .then(() => boundedReviewBody(request, 4_096).json())
      .catch(() => null) as { expectedRevision?: unknown } | null;
    if (typeof body?.expectedRevision !== "number") {
      return reviewError({ code: "BAD_REQUEST", message: "Supply the current review revision." });
    }
    const result = await changeStatementOperation(db, env.BUCKET, scope, selected.id, "confirm", body.expectedRevision,
      request.headers.get("idempotency-key") ?? "");
    return result.ok ? reviewJson(result.data) : reviewError(result.error);
  });
}
