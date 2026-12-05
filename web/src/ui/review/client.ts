import type { Download, ReviewClient, ReviewErrorResponse, ReviewResult, ReviewScope } from "../../review/contract";

const endpoint = ({ companyId, period }: ReviewScope) => `/api/reviews/${encodeURIComponent(companyId)}/${encodeURIComponent(period)}`;
const record = (kind: string, id: string) => `/${kind}/${encodeURIComponent(id)}`;
type Method = "GET" | "POST" | "PATCH" | "PUT";

export function errorMessage(error: ReviewErrorResponse["error"]) {
  return error.code === "SIGN_IN_REQUIRED" ? "Sign in again to continue." : error.message;
}

function unavailable(): ReviewResult<never> {
  return { ok: false, error: { code: "SERVICE_UNAVAILABLE", message: "Review information is temporarily unavailable.", retry: true } };
}

function attachmentName(header: string | null) {
  const encoded = /(?:^|;)\s*filename\*=UTF-8''([^;]+)/i.exec(header ?? "")?.[1];
  if (encoded) {
    try { return decodeURIComponent(encoded); } catch { /* Use the compatible filename below. */ }
  }
  return /(?:^|;)\s*filename="([^"]+)"/i.exec(header ?? "")?.[1] ?? "download";
}

export function createReviewClient(fetcher: typeof fetch = fetch): ReviewClient {
  async function request<T>(
    path: string,
    { method = "GET", input, key, signal, download = false }:
    { method?: Method; input?: object; key?: string; signal?: AbortSignal; download?: boolean } = {},
  ): Promise<ReviewResult<T>> {
    const headers = new Headers({ Accept: download ? "*/*" : "application/json" });
    if (key) headers.set("Idempotency-Key", key);
    const multipart = input instanceof FormData;
    if (input && !multipart) headers.set("Content-Type", "application/json");
    try {
      const response = await fetcher(path, {
        method, headers, signal, cache: "no-store", mode: "same-origin", credentials: "same-origin",
        body: input === undefined ? undefined : multipart ? input : JSON.stringify(input),
      });
      if (response.status === 401) return { ok: false, error: { code: "SIGN_IN_REQUIRED" } };
      if (!response.ok) {
        const body = await response.json() as Partial<ReviewErrorResponse>;
        return body.error && typeof body.error.code === "string" ? { ok: false, error: body.error } : unavailable();
      }
      if (download) {
        const file: Download = {
          body: await response.blob(),
          filename: attachmentName(response.headers.get("Content-Disposition")),
          contentType: response.headers.get("Content-Type") ?? "application/octet-stream",
        };
        return { ok: true, data: file as T };
      }
      return { ok: true, data: await response.json() as T };
    } catch {
      return unavailable();
    }
  }

  return {
    read: ({ scope, signal }) => request(endpoint(scope), { signal }),
    select: (scope) => request("/api/reviews/selection", { method: "PUT", input: scope }),
    statementTemplate: ({ scope, signal }) => request(endpoint(scope) + "/statement-template", { signal, download: true }),
    reserveBatch: ({ scope, input, idempotencyKey }) => request(endpoint(scope) + "/batches", { method: "POST", input, key: idempotencyKey }),
    upload: ({ scope, input, idempotencyKey }) => {
      const form = new FormData();
      form.set("kind", input.kind);
      form.set("batchId", input.batchId);
      form.set("itemId", input.itemId);
      form.set("file", input.file, input.file.name);
      if (input.replaceSlotId) {
        form.set("replaceSlotId", input.replaceSlotId);
        form.set("expectedFileVersionId", input.expectedFileVersionId);
      }
      return request(endpoint(scope) + "/uploads", { method: "POST", input: form, key: idempotencyKey });
    },
    readOperation: ({ scope, operationId, signal }) => request(endpoint(scope) + record("operations", operationId), { signal }),
    confirmOperation: ({ scope, operationId, input, idempotencyKey }) =>
      request(endpoint(scope) + record("operations", operationId) + "/confirm", { method: "POST", input, key: idempotencyKey }),
    cancelOperation: ({ scope, operationId, input, idempotencyKey }) =>
      request(endpoint(scope) + record("operations", operationId) + "/cancel", { method: "POST", input, key: idempotencyKey }),
    advanceChecks: ({ scope, idempotencyKey }) => request(endpoint(scope) + "/checks/advance", { method: "POST", key: idempotencyKey }),
    retryFile: ({ scope, fileVersionId, idempotencyKey }) =>
      request(endpoint(scope) + record("files", fileVersionId) + "/retry", { method: "POST", key: idempotencyKey }),
    readOriginal: ({ scope, fileVersionId, signal }) =>
      request(endpoint(scope) + record("files", fileVersionId) + "/original", { signal, download: true }),
    readLine: ({ scope, lineId, signal }) => request(endpoint(scope) + record("lines", lineId), { signal }),
    updateLinks: ({ scope, lineId, input, idempotencyKey }) =>
      request(endpoint(scope) + record("lines", lineId) + "/links", { method: "PUT", input, key: idempotencyKey }),
    updateLine: ({ scope, lineId, input, idempotencyKey }) =>
      request(endpoint(scope) + record("lines", lineId), { method: "PATCH", input, key: idempotencyKey }),
    readDraft: ({ scope, signal }) => request(endpoint(scope) + "/draft", { signal }),
    suggestDraft: ({ scope, input }) => request(endpoint(scope) + "/draft/suggest", { method: "POST", input }),
    saveDraft: ({ scope, input, idempotencyKey }) => request(endpoint(scope) + "/draft", { method: "PUT", input, key: idempotencyKey }),
    previewDraftEmail: ({ scope, input }) => request(endpoint(scope) + "/draft/email-preview", { method: "POST", input }),
    cleanMonth: ({ scope, input, idempotencyKey }) => request(endpoint(scope) + "/clean", { method: "POST", input, key: idempotencyKey }),
    loadSample: ({ scope, input, idempotencyKey }) => request(endpoint(scope) + "/sample", { method: "POST", input, key: idempotencyKey }),
    signOff: ({ scope, input, idempotencyKey }) => request(endpoint(scope) + "/sign-off", { method: "POST", input, key: idempotencyKey }),
    exportCsv: ({ scope, signal }) => request(endpoint(scope) + "/export.csv", { signal, download: true }),
  };
}
