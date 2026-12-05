import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NextRequest } from "next/server";
import { beforeEach, expect, test, vi } from "vitest";
import { getSession } from "../session";
import { requireAccountantPage, withAccountantApi } from "./accountant";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("../session", () => ({ SESSION_COOKIE_NAME: "kino_session", getSession: vi.fn() }));

const redirectSignal = new Error("redirect");
const accountant = { userId: "existing-owner-key", displayName: "Kino Accountant" };

function useRequestHeaders(headers: HeadersInit) {
  const cookieJar = new NextRequest("https://kino.example", { headers }).cookies;
  vi.mocked(cookies, { partial: true }).mockResolvedValue({ get: cookieJar.get.bind(cookieJar) });
}

beforeEach(() => {
  vi.resetAllMocks();
  useRequestHeaders({});
  vi.mocked(redirect).mockImplementation(() => { throw redirectSignal; });
  vi.mocked(getSession).mockImplementation(async (token) => token === "valid-token" ? accountant : null);
});

test("takes the workspace owner and display name from the same Kino session for pages and APIs", async () => {
  useRequestHeaders({
    Cookie: "kino_session=valid-token",
    "oai-authenticated-user-id": "other-account",
  });
  const response = Response.json({ data: "workspace" });
  const read = vi.fn(async () => response);

  expect(await requireAccountantPage("/company-setup")).toEqual(accountant);
  expect(await withAccountantApi(read)).toBe(response);
  expect(read).toHaveBeenCalledExactlyOnceWith(accountant);
  expect(vi.mocked(getSession).mock.calls).toEqual([["valid-token"], ["valid-token"]]);
  expect(redirect).not.toHaveBeenCalled();
});

test.each([undefined, "unrecognized-token"])("ignores Sites identity on API requests without a valid Kino session (%s)", async (token) => {
  const headers = new Headers({
    "oai-authenticated-user-id": accountant.userId,
    "oai-authenticated-user-email": "accountant@example.test",
  });
  if (token) headers.set("Cookie", `kino_session=${token}`);
  useRequestHeaders(headers);
  const read = vi.fn();

  const response = await withAccountantApi(read);

  expect(getSession).toHaveBeenCalledExactlyOnceWith(token);
  expect(read).not.toHaveBeenCalled();
  expect(redirect).not.toHaveBeenCalled();
  expect(response.status).toBe(401);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ error: { code: "SIGN_IN_REQUIRED" } });
});

test.each([
  ["/company-setup", "/company-setup"],
  ["/month-end-review", "/month-end-review"],
  ["/company-setup?view=all#profiles", "/month-end-review"],
  ["https://example.org", "/month-end-review"],
  ["//example.org", "/month-end-review"],
  ["/callback", "/month-end-review"],
])("redirects signed-out page requests with an allowlisted return path for %s", async (returnTo, expectedReturn) => {
  useRequestHeaders({ "oai-authenticated-user-id": accountant.userId });
  const read = vi.fn();

  await expect(requireAccountantPage(returnTo).then(read)).rejects.toBe(redirectSignal);
  expect(read).not.toHaveBeenCalled();
  expect(redirect).toHaveBeenCalledExactlyOnceWith(`/login?returnTo=${encodeURIComponent(expectedReturn)}`);
});
