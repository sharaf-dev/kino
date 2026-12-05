import { env } from "cloudflare:workers";
import { headers } from "next/headers";
import { beforeEach, expect, test, vi } from "vitest";
import { selectCompany } from "../../../../src/server/store/select";
import { createWorkspaceClient } from "../../../../src/ui/workspace/client";
import { makeSnapshot } from "../../../../src/workspace/testing/snapshot";
import { PATCH } from "./route";

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("../../../../src/server/store/select", () => ({ selectCompany: vi.fn() }));

const ownerId = "synthetic-owner";
const requester = "accountant@example.test";
const site = "https://kino.example";
const path = "/api/workspace/selection";

function setIdentity(id?: string) {
  vi.mocked(headers).mockResolvedValue(new Headers(id === undefined ? {} : {
    "oai-authenticated-user-id": id,
    "oai-authenticated-user-email": requester,
  }));
}

function selectionRequest(body: object) {
  return new Request(new URL(path, site), {
    method: "PATCH",
    headers: { Origin: site, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  env.ACCOUNTANT_USER_ID = ownerId;
  setIdentity(ownerId);
});

test("the browser sends only companyId and receives the store's period and scoped counts", async () => {
  const snapshot = makeSnapshot({
    accountant: { displayName: requester },
    selection: { companyId: "meranti", period: "2026-12" },
    summary: { transactionCount: 7, supportingDocumentCount: 8 },
  });
  const { companies, selection, summary } = snapshot;
  vi.mocked(selectCompany).mockResolvedValue({ ok: true, snapshot: { companies, selection, summary } });
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
    expect(url).toBe(path);
    expect(init?.method).toBe("PATCH");
    expect(init?.body).toBe(JSON.stringify({ companyId: "meranti" }));
    const requestHeaders = new Headers(init?.headers);
    requestHeaders.set("Origin", site);
    const response = await PATCH(new Request(new URL(path, site), { ...init, headers: requestHeaders }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    return response;
  });

  await expect(createWorkspaceClient(fetcher).select("meranti")).resolves.toEqual({ ok: true, snapshot });
  expect(selectCompany).toHaveBeenCalledExactlyOnceWith(ownerId, "meranti");
});

test("unknown targets return a private 404", async () => {
  vi.mocked(selectCompany).mockResolvedValue({ ok: false, error: { code: "COMPANY_NOT_FOUND" } });

  const response = await PATCH(selectionRequest({ companyId: "unknown" }));

  expect(response.status).toBe(404);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ error: { code: "COMPANY_NOT_FOUND" } });
  expect(selectCompany).toHaveBeenCalledExactlyOnceWith(ownerId, "unknown");
});

test.each([
  { id: undefined, status: 401, code: "SIGN_IN_REQUIRED" },
  { id: "wrong-owner", status: 403, code: "ACCESS_DENIED" },
])("denies a selection call with $status before contacting the store", async ({ id, status, code }) => {
  setIdentity(id);

  const response = await PATCH(selectionRequest({ companyId: "meranti" }));

  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error: { code } });
  expect(selectCompany).not.toHaveBeenCalled();
});
