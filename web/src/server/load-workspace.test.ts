import { unstable_noStore as noStore } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { beforeEach, expect, test, vi } from "vitest";
import ProtectedWorkspaceLayout from "../../app/(workspace)/layout";
import { GET } from "../../app/api/workspace/route";
import { makeSnapshot } from "../workspace/testing/snapshot";
import { loadWorkspace } from "./load-workspace";
import { getSession } from "./session";
import { readWorkspace } from "./store/read";

vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn(), cookies: async () => new Map() }));
vi.mock("./session", () => ({ SESSION_COOKIE_NAME: "kino_session", getSession: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("./store/read", () => ({ readWorkspace: vi.fn() }));

const ownerId = "synthetic-owner";
const returnTo = "/company-setup";
const redirectSignal = new Error("redirect");

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(headers).mockResolvedValue(new Headers({
    "x-kino-workspace-path": returnTo,
    "oai-authenticated-user-id": ownerId,
    "oai-authenticated-user-email": "accountant@example.test",
  }));
  vi.mocked(getSession).mockResolvedValue({
    userId: ownerId, displayName: "Verified Accountant",
  });
  vi.mocked(redirect).mockImplementation(() => { throw redirectSignal; });
});

test("rejects GET and redirects the protected layout before accessing workspace data", async () => {
  vi.mocked(getSession).mockResolvedValue(null);

  const response = await GET();
  expect(response.status).toBe(401);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ error: { code: "SIGN_IN_REQUIRED" } });
  await expect(ProtectedWorkspaceLayout({ children: "Private workspace content" })).rejects.toBe(redirectSignal);
  expect(redirect).toHaveBeenCalledExactlyOnceWith("/login?returnTo=%2Fcompany-setup");
  expect(readWorkspace).not.toHaveBeenCalled();
});

test("reads a fresh owner-scoped snapshot for GET and page requests", async () => {
  const first = makeSnapshot({ accountant: { displayName: "Verified Accountant" } });
  const second = makeSnapshot({
    accountant: first.accountant,
    selection: { companyId: "meranti", period: "2026-12" },
    summary: { transactionCount: 3, supportingDocumentCount: 7 },
  });
  const withPrivateFields = (snapshot: typeof first) => ({
    ...snapshot,
    accountant: { displayName: "Untrusted" },
    companies: snapshot.companies.map((company) => ({ ...company, ownerId })),
    selection: { ...snapshot.selection, ownerId },
    ownerId,
  });
  vi.mocked(readWorkspace)
    .mockResolvedValueOnce(withPrivateFields(first))
    .mockResolvedValueOnce(withPrivateFields(second));

  const response = await GET();
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(await response.json()).toEqual(first);
  await expect(loadWorkspace(returnTo)).resolves.toEqual(second);
  expect(noStore).toHaveBeenCalledOnce();
  expect(vi.mocked(readWorkspace).mock.calls).toEqual([[ownerId], [ownerId]]);
});
