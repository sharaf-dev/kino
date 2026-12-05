import { z } from "zod";
import type { ChatGPTUser } from "../../app/chatgpt-auth";
import type {
  FieldErrors,
  WorkspaceData,
  WorkspaceError,
  WorkspaceStore,
} from "../workspace/contract";
import { profileInputSchema } from "../workspace/profile-validation";
import { withAccountantApi } from "./access/accountant";

const createSchema = profileInputSchema.extend({
  id: z.string().trim().uuid("Provide a new company ID."),
});
const editSchema = profileInputSchema.extend({
  version: z.number().int().positive().safe(),
});
const selectionSchema = z.object({
  companyId: z.string().trim().min(1, "Select a company."),
});
const inputFields = [
  "name", "contactName", "email", "phone", "id", "version", "companyId",
] as const satisfies readonly (keyof FieldErrors)[];

function json(body: unknown, status: number) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

function failure(status: number, error: WorkspaceError) {
  return json({ error }, status);
}

function snapshotResponse(accountant: ChatGPTUser, data: WorkspaceData, status = 200) {
  const {
    companies,
    selection: { companyId, period },
    summary: { transactionCount, supportingDocumentCount },
  } = data;

  return json({
    accountant: { displayName: accountant.displayName },
    companies: companies.map(({ id, version, name, contactName, email, phone }) => ({
      id, version, name, contactName, email, phone,
    })),
    selection: { companyId, period },
    summary: { transactionCount, supportingDocumentCount },
  }, status);
}

function authorizedResponse(handle: (accountant: ChatGPTUser) => Promise<Response>) {
  return withAccountantApi(async (accountant) => {
    try {
      return await handle(accountant);
    } catch {
      return failure(503, { code: "WORKSPACE_UNAVAILABLE" });
    }
  });
}

function writeResponse<Input>(
  request: Request,
  schema: z.ZodType<Input, z.ZodTypeDef, unknown>,
  handle: (accountant: ChatGPTUser, input: Input) => Promise<Response>,
) {
  return authorizedResponse(async (accountant) => {
    if (request.headers.get("origin") !== new URL(request.url).origin) {
      return failure(403, { code: "ACCESS_DENIED" });
    }

    const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (contentType !== "application/json") {
      return failure(415, { code: "UNSUPPORTED_MEDIA_TYPE" });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return failure(400, { code: "BAD_REQUEST" });
    }
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
      return failure(400, { code: "BAD_REQUEST" });
    }

    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      const fields: FieldErrors = {};
      for (const field of inputFields) {
        const issue = parsed.error.issues.find(({ path }) => path[0] === field);
        if (issue) fields[field] = issue.message;
      }
      return failure(422, { code: "INVALID_FIELDS", fields });
    }

    return handle(accountant, parsed.data);
  });
}

export function readWorkspaceResponse(read: WorkspaceStore["read"]) {
  return authorizedResponse(async (accountant) =>
    snapshotResponse(accountant, await read(accountant.userId)),
  );
}

export function createCompanyResponse(request: Request, create: WorkspaceStore["create"]) {
  return writeResponse(request, createSchema, async (accountant, { id, ...profile }) => {
    const result = await create(accountant.userId, id, profile);
    return snapshotResponse(accountant, result.snapshot, result.created ? 201 : 200);
  });
}

export function editCompanyResponse(request: Request, id: string, edit: WorkspaceStore["edit"]) {
  return writeResponse(request, editSchema, async (accountant, { version, ...profile }) => {
    const result = await edit(accountant.userId, id, version, profile);
    if (!result.ok) {
      return failure(result.error.code === "STALE_PROFILE" ? 409 : 404, result.error);
    }
    return snapshotResponse(accountant, result.snapshot);
  });
}

export function selectCompanyResponse(request: Request, select: WorkspaceStore["select"]) {
  return writeResponse(request, selectionSchema, async (accountant, { companyId }) => {
    const result = await select(accountant.userId, companyId);
    if (!result.ok) return failure(404, result.error);
    return snapshotResponse(accountant, result.snapshot);
  });
}
