import { z } from "zod";
import type {
  ProfileInput,
  Snapshot,
  WorkspaceClient,
  WorkspaceError,
  WorkspaceResult,
} from "../../workspace/contract";

const snapshotSchema = z.object({
  accountant: z.object({ displayName: z.string() }),
  companies: z.array(z.object({
    id: z.string(),
    version: z.number().int().positive(),
    name: z.string(),
    contactName: z.string(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
  })),
  selection: z.object({ companyId: z.string(), period: z.string() }),
  summary: z.object({
    transactionCount: z.number().int().nonnegative(),
    supportingDocumentCount: z.number().int().nonnegative(),
  }),
}) satisfies z.ZodType<Snapshot>;

const invalidFieldsSchema = z.object({
  error: z.object({
    code: z.literal("INVALID_FIELDS"),
    fields: z.object({
      name: z.string().optional(),
      contactName: z.string().optional(),
      email: z.string().optional(),
      phone: z.string().optional(),
      id: z.string().optional(),
      version: z.string().optional(),
      companyId: z.string().optional(),
    }),
  }),
});

const statusErrors: Partial<Record<number, Exclude<WorkspaceError["code"], "INVALID_FIELDS">>> = {
  400: "BAD_REQUEST",
  401: "SIGN_IN_REQUIRED",
  403: "ACCESS_DENIED",
  404: "COMPANY_NOT_FOUND",
  409: "STALE_PROFILE",
  415: "UNSUPPORTED_MEDIA_TYPE",
  503: "WORKSPACE_UNAVAILABLE",
};

function unavailable(): WorkspaceResult {
  return { ok: false, error: { code: "WORKSPACE_UNAVAILABLE" } };
}

function profileBody({ name, contactName, email, phone }: ProfileInput): ProfileInput {
  return { name, contactName, email, phone };
}

export function createWorkspaceClient(fetcher: typeof fetch = fetch): WorkspaceClient {
  async function request(
    path: string,
    method: "GET" | "POST" | "PATCH",
    body?: object,
  ): Promise<WorkspaceResult> {
    try {
      const response = await fetcher(path, {
        method,
        mode: "same-origin",
        credentials: "same-origin",
        cache: "no-store",
        headers: body === undefined
          ? { Accept: "application/json" }
          : { Accept: "application/json", "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });

      if (response.ok) {
        const parsed = snapshotSchema.safeParse(await response.json());
        return parsed.success ? { ok: true, snapshot: parsed.data } : unavailable();
      }

      if (response.status === 422) {
        const parsed = invalidFieldsSchema.safeParse(await response.json());
        return parsed.success ? { ok: false, error: parsed.data.error } : unavailable();
      }

      const code = statusErrors[response.status];
      return code ? { ok: false, error: { code } } : unavailable();
    } catch {
      return unavailable();
    }
  }

  return {
    read: () => request("/api/workspace", "GET"),
    create: (id, profile) => request("/api/companies", "POST", { ...profileBody(profile), id }),
    edit: (id, version, profile) =>
      request(`/api/companies/${encodeURIComponent(id)}`, "PATCH", { ...profileBody(profile), version }),
    select: (companyId) => request("/api/workspace/selection", "PATCH", { companyId }),
  };
}
