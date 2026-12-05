import { env } from "cloudflare:workers";
import {
  boundedReviewBody, maxMultipartBytes, maxOriginalMiB, readUploadRequest, ReviewBodyTooLarge, uploadReviewOriginal,
} from "@/src/server/review/files";
import { reviewError, reviewJson, withReviewApi } from "@/src/server/review/guard";

type Context = { params: Promise<{ companyId: string; period: string }> };

export async function POST(request: Request, { params }: Context) {
  return withReviewApi(request, await params, async ({ db, scope }) => {
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "multipart/form-data") {
      return reviewError({ code: "UNSUPPORTED_MEDIA_TYPE", message: "Send the original as a multipart upload." });
    }
    let form: FormData;
    try {
      form = await boundedReviewBody(request, maxMultipartBytes).formData();
    } catch (error) {
      if (error instanceof ReviewBodyTooLarge) {
        return reviewJson({ error: { code: "BAD_REQUEST", message: `Use an original no larger than ${maxOriginalMiB} MiB.` } }, 413);
      }
      return reviewError({ code: "BAD_REQUEST", message: "Enter a valid file upload." });
    }
    const input = readUploadRequest(form);
    if (!input) return reviewError({ code: "BAD_REQUEST", message: "Enter a valid file upload." });
    if (!env.BUCKET) return reviewError({ code: "SERVICE_UNAVAILABLE", message: "File storage is temporarily unavailable.", retry: true });
    const result = await uploadReviewOriginal(db, env.BUCKET, scope, request.headers.get("idempotency-key") ?? "", input);
    return result.ok ? reviewJson(result.data, input.kind === "proof" ? 201 : 202) : reviewError(result.error);
  });
}
