import { env } from "cloudflare:workers";
import { unstable_noStore as noStore } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { beforeEach, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ProtectedWorkspaceLayout from "../../app/(workspace)/layout";
import { GET } from "../../app/api/workspace/route";
import { makeSnapshot } from "../workspace/testing/snapshot";
import { loadWorkspace } from "./load-workspace";
import { readWorkspace } from "./store/read";

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("./store/read", () => ({ readWorkspace: vi.fn() }));

const ownerId = "synthetic-owner";
const returnTo = "/company-setup";
const redirectSignal = new Error("redirect");

function setIdentity(id: string | null) {
  vi.mocked(headers).mockResolvedValue(new Headers(id === null ? {} : {
    "oai-authenticated-user-id": id,
    "oai-authenticated-user-email": "accountant@example.test",
    "oai-authenticated-user-full-name": "Verified%20Accountant",
    "oai-authenticated-user-full-name-encoding": "percent-encoded-utf-8",
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  env.ACCOUNTANT_USER_ID = ownerId;
  setIdentity(ownerId);
  vi.mocked(redirect).mockImplementation(() => { throw redirectSignal; });
});

test("GET requires sign-in and the page preserves its return path", async () => {
  delete env.ACCOUNTANT_USER_ID;
  setIdentity(null);

  const response = await GET();
  expect(response.status).toBe(401);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ error: { code: "SIGN_IN_REQUIRED" } });
  await expect(loadWorkspace(returnTo)).rejects.toBe(redirectSignal);
  expect(redirect).toHaveBeenCalledExactlyOnceWith("/signin-with-chatgpt?return_to=%2Fcompany-setup");
  expect(readWorkspace).not.toHaveBeenCalled();
});

test.each([
  { configuredId: ownerId, actualId: "another-synthetic-user" },
  { configuredId: undefined, actualId: ownerId },
])("denies GET and renders the appropriate page before bootstrapping for $actualId with configuration $configuredId", async ({ configuredId, actualId }) => {
  env.ACCOUNTANT_USER_ID = configuredId;
  setIdentity(actualId);

  const response = await GET();
  expect(response.status).toBe(403);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ error: { code: "ACCESS_DENIED" } });
  const markup = renderToStaticMarkup(await ProtectedWorkspaceLayout({
    children: "Private workspace content",
  }));
  if (configuredId) {
    expect(markup).toContain("<h1>Access denied</h1>");
    expect(markup).not.toContain(actualId);
    expect(markup).not.toContain(configuredId);
  } else {
    expect(markup).toContain("<h1>Workspace setup required</h1>");
    expect(markup).toContain("<code>ACCOUNTANT_USER_ID</code>");
    expect(markup).toContain(`<code>${actualId}</code>`);
  }
  expect(markup).not.toContain("Private workspace content");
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
  await expect(loadWorkspace(returnTo)).resolves.toEqual({
    status: "authorized", snapshot: second,
  });
  expect(noStore).toHaveBeenCalledOnce();
  expect(vi.mocked(readWorkspace).mock.calls).toEqual([[ownerId], [ownerId]]);
});
