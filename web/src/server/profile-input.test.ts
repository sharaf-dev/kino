import { env } from "cloudflare:workers";
import { headers } from "next/headers";
import { beforeEach, expect, test, vi } from "vitest";
import { PATCH } from "../../app/api/companies/[id]/route";
import { POST } from "../../app/api/companies/route";
import { makeSnapshot } from "../workspace/testing/snapshot";
import { createCompanySchema, editCompanySchema } from "./profile-input";
import { createCompany, editCompany } from "./store/profiles";

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("./store/profiles", () => ({ createCompany: vi.fn(), editCompany: vi.fn() }));

const ownerId = "synthetic-owner";
const origin = "https://kino.example";
const id = "7538b9ca-c33c-4b38-a09e-6c2353df85c9";
const profile = { name: "Demo Company", contactName: "Demo Contact", email: null, phone: null };
const snapshot = makeSnapshot({ accountant: { displayName: "accountant@example.test" } });
const { companies, selection, summary } = snapshot;
const data = { companies, selection, summary };

function apiRequest(method: "POST" | "PATCH", body: object, companyId?: string) {
  const path = companyId ? `/api/companies/${companyId}` : "/api/companies";
  return new Request(new URL(path, origin), {
    method,
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function patch(body: object, companyId = "primary") {
  return PATCH(apiRequest("PATCH", body, companyId), { params: Promise.resolve({ id: companyId }) });
}

beforeEach(() => {
  vi.resetAllMocks();
  env.ACCOUNTANT_USER_ID = ownerId;
  vi.mocked(headers).mockResolvedValue(new Headers({
    "oai-authenticated-user-id": ownerId,
    "oai-authenticated-user-email": "accountant@example.test",
  }));
});

test("trims profile fields before validating length and preserves punctuation in valid fields", () => {
  const name = "x".repeat(120);
  const contactName = "y".repeat(120);
  const email = `${"a".repeat(232)}+alias@example.test`;
  const phone = `+60 (03) ${"1".repeat(31)}`;
  expect(email.length).toBe(251);
  const longestEmail = `abc${email}`;
  expect(longestEmail.length).toBe(254);
  expect(phone.length).toBe(40);
  const atLimit = { id, name, contactName, email: longestEmail, phone };
  const padded = Object.fromEntries(Object.entries(atLimit).map(([key, value]) => [key, ` ${value} `]));
  expect(createCompanySchema.parse(padded)).toEqual(atLimit);

  const tooLong = { id, name: `${name}x`, contactName: `${contactName}y`, email: `a${longestEmail}`, phone: `${phone}1` };
  const result = createCompanySchema.safeParse(tooLong);
  if (result.success) throw new Error("Expected the overlong fields to be rejected");
  expect(result.error.issues.map(({ path }) => path[0])).toEqual(["name", "contactName", "email", "phone"]);
});

test("validates required names, single address syntax, create IDs and safe edit versions", () => {
  expect(createCompanySchema.safeParse({ ...profile, id: "primary" }).success).toBe(false);
  expect(createCompanySchema.safeParse({ ...profile, id, name: " " }).success).toBe(false);
  expect(createCompanySchema.safeParse({ ...profile, id, contactName: " " }).success).toBe(false);
  for (const email of ["demo", "<demo@example.test>", "demo@-example.test", "a@b.test,c@d.test"]) {
    expect(createCompanySchema.safeParse({ ...profile, id, email }).success).toBe(false);
  }
  for (const version of [0, -1, 1.2, "1", Number.MAX_SAFE_INTEGER + 1]) {
    expect(editCompanySchema.safeParse({ ...profile, version }).success).toBe(false);
  }
  expect(editCompanySchema.parse({ ...profile, version: 1, email: "  ", phone: "" })).toEqual({ ...profile, version: 1 });
});

test("POST passes only the normalized profile through and returns 201 or replay 200", async () => {
  vi.mocked(createCompany)
    .mockResolvedValueOnce({ snapshot: data, created: true })
    .mockResolvedValueOnce({ snapshot: data, created: false });
  const body = { id: ` ${id} `, name: ` ${profile.name} `, contactName: ` ${profile.contactName} `, email: " ", phone: "", ownerId: "untrusted" };
  for (const status of [201, 200]) {
    const response = await POST(apiRequest("POST", body));
    expect(response.status).toBe(status);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual(snapshot);
  }
  expect(vi.mocked(createCompany).mock.calls).toEqual([[ownerId, id, profile], [ownerId, id, profile]]);
});

test("PATCH uses the URL ID and maps success, unknown targets and stale versions", async () => {
  vi.mocked(editCompany)
    .mockResolvedValueOnce({ ok: true, snapshot: data })
    .mockResolvedValueOnce({ ok: false, error: { code: "COMPANY_NOT_FOUND" } })
    .mockResolvedValueOnce({ ok: false, error: { code: "STALE_PROFILE" } });
  const body = { ...profile, version: 2, id: "untrusted" };
  const updated = await patch(body);
  expect(updated.status).toBe(200);
  expect(await updated.json()).toEqual(snapshot);
  const missing = await patch(body, "unknown");
  expect(missing.status).toBe(404);
  expect(await missing.json()).toEqual({ error: { code: "COMPANY_NOT_FOUND" } });
  const stale = await patch(body);
  expect(stale.status).toBe(409);
  expect(await stale.json()).toEqual({ error: { code: "STALE_PROFILE" } });
  expect(vi.mocked(editCompany).mock.calls).toEqual([
    [ownerId, "primary", 2, profile],
    [ownerId, "unknown", 2, profile],
    [ownerId, "primary", 2, profile],
  ]);
});

test("both profile routes deny signed-out or wrong-account requests before writes", async () => {
  vi.mocked(headers).mockResolvedValue(new Headers());
  expect((await POST(apiRequest("POST", { ...profile, id }))).status).toBe(401);
  expect((await patch({ ...profile, version: 1 })).status).toBe(401);
  vi.mocked(headers).mockResolvedValue(new Headers({
    "oai-authenticated-user-id": "another-account",
    "oai-authenticated-user-email": "accountant@example.test",
  }));
  expect((await POST(apiRequest("POST", { ...profile, id }))).status).toBe(403);
  expect((await patch({ ...profile, version: 1 })).status).toBe(403);
  expect(createCompany).not.toHaveBeenCalled();
  expect(editCompany).not.toHaveBeenCalled();
});
