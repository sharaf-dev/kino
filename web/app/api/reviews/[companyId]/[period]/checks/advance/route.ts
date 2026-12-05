import { env, waitUntil } from "cloudflare:workers";
import { advanceReviewChecks } from "@/src/server/review/advance";
import { reviewJson, withReviewApi } from "@/src/server/review/guard";
import { createProofReader } from "@/src/server/review/proof-reader";

type Context = { params: Promise<{ companyId: string; period: string }> };

export async function POST(request: Request, { params }: Context) {
  return withReviewApi(request, await params, async ({ db, scope }) => {
    const { BUCKET, OPENAI_API_KEY, KINO_REVIEW_MODEL } = env;
    const result = await advanceReviewChecks(db, scope, {
      bucket: BUCKET,
      reader: (companyName) => createProofReader({ apiKey: OPENAI_API_KEY, companyName, model: KINO_REVIEW_MODEL }),
      schedule: (task) => waitUntil(task()),
    });
    return reviewJson(result.progress, result.status);
  });
}
