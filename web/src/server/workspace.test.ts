import { env } from "cloudflare:workers";
import { headers } from "next/headers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceStore } from "../workspace/contract";
import { makeSnapshot } from "../workspace/testing/snapshot";
import {
  createCompanyResponse,
  editCompanyResponse,
  readWorkspaceResponse,
  selectCompanyResponse,
} from "./workspace";

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const site = "https://kino.example";
const ownerId = "accountant";
const id = "7538b9ca-c33c-4b38-a09e-6c2353df85c9";
const profile = { name: "Demo Studio", contactName: "Jo Lee", email: null, phone: null };
const { companies, selection, summary } = makeSnapshot();
const data = { companies, selection, summary };

function request(
  body: string,
  {
    origin = site,
    contentType = "application/json",
    path = "/api/companies",
    method = "POST",
  } = {},
) {
  const requestHeaders = new Headers({ "Content-Type": contentType });
  if (origin) requestHeaders.set("Origin", origin);
  return new Request(new URL(path, site), { method, body, headers: requestHeaders });
}

async function expectJson(response: Response, status: number, body: unknown) {
  expect(response.status).toBe(status);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(response.headers.get("Content-Type")).toContain("application/json");
  expect(await response.json()).toEqual(body);
}

beforeEach(() => {
  env.ACCOUNTANT_USER_ID = ownerId;
  vi.mocked(headers).mockResolvedValue(new Headers({
    "oai-authenticated-user-id": ownerId,
    "oai-authenticated-user-email": "accountant@example.test",
    "oai-authenticated-user-full-name": "Demo%20Accountant",
    "oai-authenticated-user-full-name-encoding": "percent-encoded-utf-8",
  }));
});

describe("workspace responses", () => {
  it("scopes GET to the signed-in owner and exposes only product fields", async () => {
    const read = vi.fn(async () => ({
      ...data,
      companies: data.companies.map((company) => ({ ...company, ownerId })),
      selection: { ...data.selection, ownerId },
      accountant: { displayName: "Untrusted" },
    }));

    await expectJson(await readWorkspaceResponse(read), 200, makeSnapshot());
    expect(read).toHaveBeenCalledExactlyOnceWith(ownerId);
  });

  it.each([true, false])("POST passes normalized profile and create ID (created=%s)", async (created) => {
    const create = vi.fn(async () => ({ snapshot: data, created }));
    const req = request(JSON.stringify({
      id, name: " Demo Studio ", contactName: "Jo Lee   ", email: "  ", phone: null,
      ownerId: "someone else", accountant: { displayName: "Untrusted" },
    }), { contentType: "Application/JSON; charset=utf-8" });

    await expectJson(await createCompanyResponse(req, create), created ? 201 : 200, makeSnapshot());
    expect(create).toHaveBeenCalledExactlyOnceWith(ownerId, id, profile);
  });

  it("PATCHes a company using the route ID and submitted version", async () => {
    const edit = vi.fn<WorkspaceStore["edit"]>().mockResolvedValue({ ok: true, snapshot: data });
    const req = request(JSON.stringify({
      ...profile, email: " jo@example ", phone: " (03) 100-200 ", version: 2,
    }), { method: "PATCH", path: "/api/companies/primary" });

    await expectJson(await editCompanyResponse(req, "primary", edit), 200, makeSnapshot());
    expect(edit).toHaveBeenCalledExactlyOnceWith(ownerId, "primary", 2, {
      ...profile, email: "jo@example", phone: "(03) 100-200",
    });
  });

  it("PATCHes the selected company without accepting the submitted period", async () => {
    const select = vi.fn<WorkspaceStore["select"]>().mockResolvedValue({ ok: true, snapshot: data });
    const req = request(JSON.stringify({ companyId: " meranti ", period: "1900-01" }), {
      method: "PATCH", path: "/api/workspace/selection",
    });

    await expectJson(await selectCompanyResponse(req, select), 200, makeSnapshot());
    expect(select).toHaveBeenCalledExactlyOnceWith(ownerId, "meranti");
  });

  it.each([
    { origin: "https://other.example", contentType: "application/json", body: "{}", status: 403, code: "ACCESS_DENIED" },
    { origin: "", contentType: "application/json", body: "{}", status: 403, code: "ACCESS_DENIED" },
    { origin: site, contentType: "text/plain", body: "{}", status: 415, code: "UNSUPPORTED_MEDIA_TYPE" },
    { origin: site, contentType: "application/json", body: "{", status: 400, code: "BAD_REQUEST" },
    { origin: site, contentType: "application/json", body: "null", status: 400, code: "BAD_REQUEST" },
    { origin: site, contentType: "application/json", body: "[]", status: 400, code: "BAD_REQUEST" },
  ])("rejects invalid write envelopes with $code", async ({ origin, contentType, body, status, code }) => {
    const create = vi.fn();
    const response = await createCompanyResponse(request(body, { origin, contentType }), create);

    await expectJson(response, status, { error: { code } });
    expect(create).not.toHaveBeenCalled();
  });

  it("rejects invalid create fields together before touching the store", async () => {
    const create = vi.fn();
    const req = request(JSON.stringify({
      id: "primary", name: " ", contactName: "A".repeat(121),
      email: "a@example.test,b@example.test", phone: "9".repeat(41),
    }));

    await expectJson(await createCompanyResponse(req, create), 422, {
      error: { code: "INVALID_FIELDS", fields: {
        id: expect.any(String), name: expect.any(String), contactName: expect.any(String),
        email: "Enter one valid email address.", phone: expect.any(String),
      } },
    });
    expect(create).not.toHaveBeenCalled();
  });

  it("rejects a noninteger version and an empty selection", async () => {
    const edit = vi.fn();
    const select = vi.fn();
    await expectJson(await editCompanyResponse(
      request(JSON.stringify({ ...profile, version: 1.5 })), "primary", edit,
    ), 422, { error: { code: "INVALID_FIELDS", fields: { version: expect.any(String) } } });
    await expectJson(await selectCompanyResponse(
      request(JSON.stringify({ companyId: " " })), select,
    ), 422, { error: { code: "INVALID_FIELDS", fields: { companyId: expect.any(String) } } });
    expect(edit).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
  });

  it("returns 404 for an unknown company and 409 for a stale profile", async () => {
    const select = vi.fn<WorkspaceStore["select"]>().mockResolvedValue({
      ok: false, error: { code: "COMPANY_NOT_FOUND" },
    });
    const edit = vi.fn<WorkspaceStore["edit"]>().mockResolvedValue({
      ok: false, error: { code: "STALE_PROFILE" },
    });

    await expectJson(await selectCompanyResponse(request('{"companyId":"missing"}'), select),
      404, { error: { code: "COMPANY_NOT_FOUND" } });
    await expectJson(await editCompanyResponse(
      request(JSON.stringify({ ...profile, version: 1 })), "primary", edit,
    ), 409, { error: { code: "STALE_PROFILE" } });
  });

  it("returns 503 for unexpected store failure and omits the failure detail", async () => {
    const read = vi.fn().mockRejectedValue(new Error("private DB detail"));

    await expectJson(await readWorkspaceResponse(read), 503, {
      error: { code: "WORKSPACE_UNAVAILABLE" },
    });
  });

  it("uses the real access adapter before handling any request or calling any store", async () => {
    const read = vi.fn();
    const create = vi.fn();
    const edit = vi.fn();
    const select = vi.fn();
    const invalidRequest = request("{", { origin: "https://other.example" });
    vi.mocked(headers).mockResolvedValueOnce(new Headers());

    await expectJson(await readWorkspaceResponse(read), 401, {
      error: { code: "SIGN_IN_REQUIRED" },
    });

    env.ACCOUNTANT_USER_ID = "different-accountant";
    for (const response of [
      await createCompanyResponse(invalidRequest, create),
      await editCompanyResponse(invalidRequest, "primary", edit),
      await selectCompanyResponse(invalidRequest, select),
    ]) {
      await expectJson(response, 403, { error: { code: "ACCESS_DENIED" } });
    }

    expect(read).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(edit).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
    expect(invalidRequest.bodyUsed).toBe(false);
  });
});
