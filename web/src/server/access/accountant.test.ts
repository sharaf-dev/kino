import { env } from "cloudflare:workers";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireAccountantPage, withAccountantApi } from "./accountant";

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const redirectSignal = new Error("redirect");
const accountantId = "local_seedy";
const accountantEmail = "seedy@sites.test";

function useIdentity(userId: string | null) {
  const identity = new Headers();
  if (userId !== null) {
    identity.set("oai-authenticated-user-id", userId);
    identity.set("oai-authenticated-user-email", accountantEmail);
    identity.set("oai-authenticated-user-full-name", "Seed%20Accountant");
    identity.set(
      "oai-authenticated-user-full-name-encoding",
      "percent-encoded-utf-8",
    );
  }
  vi.mocked(headers).mockResolvedValue(identity);
}

beforeEach(() => {
  vi.resetAllMocks();
  env.ACCOUNTANT_USER_ID = accountantId;
  useIdentity(accountantId);
  vi.mocked(redirect).mockImplementation(() => {
    throw redirectSignal;
  });
});

describe("designated accountant access", () => {
  it("uses the Sites identity on both page and API for the configured ID", async () => {
    const expected = {
      userId: accountantId,
      displayName: "Seed Accountant",
      email: accountantEmail,
      fullName: "Seed Accountant",
    };
    const response = Response.json({ data: "workspace" });
    const read = vi.fn(async () => response);

    expect(await requireAccountantPage("/company-setup")).toEqual({
      status: "authorized", accountant: expected,
    });
    expect(await withAccountantApi(read)).toBe(response);
    expect(read).toHaveBeenCalledExactlyOnceWith(expected);
    expect(redirect).not.toHaveBeenCalled();
  });

  it.each([
    {
      reason: "missing configuration",
      configuredId: undefined,
      userId: accountantId,
      pageAccess: { status: "setup-required", userId: accountantId },
    },
    {
      reason: "empty configuration",
      configuredId: "",
      userId: accountantId,
      pageAccess: { status: "setup-required", userId: accountantId },
    },
    {
      reason: "wrong ID with the same email",
      configuredId: accountantId,
      userId: "someone-else",
      pageAccess: { status: "access-denied" },
    },
  ])(
    "denies a signed-in user with $reason before any data call",
    async ({ configuredId, userId, pageAccess }) => {
      env.ACCOUNTANT_USER_ID = configuredId;
      useIdentity(userId);
      const readPage = vi.fn();
      const readApi = vi.fn();

      const access = await requireAccountantPage("/company-setup");
      if (access.status === "authorized") readPage(access.accountant);
      const response = await withAccountantApi(readApi);

      expect(access).toEqual(pageAccess);
      expect(redirect).not.toHaveBeenCalled();
      expect(readPage).not.toHaveBeenCalled();
      expect(readApi).not.toHaveBeenCalled();
      expect(response.status).toBe(403);
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
      expect(await response.json()).toEqual({ error: { code: "ACCESS_DENIED" } });
    },
  );

  it("returns a JSON sign-in error for signed-out API calls without reading data", async () => {
    useIdentity(null);
    const read = vi.fn();

    const response = await withAccountantApi(read);

    expect(read).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: { code: "SIGN_IN_REQUIRED" } });
  });

  it.each([
    ["/company-setup?view=all#profiles", "/company-setup?view=all#profiles"],
    ["https://example.org", "/"],
    ["//example.org", "/"],
    ["/a/..//example.org", "/"],
    ["/callback", "/"],
  ])(
    "redirects signed-out page requests with a safe return path for %s",
    async (returnTo, expectedReturn) => {
      useIdentity(null);
      const read = vi.fn();

      await expect(requireAccountantPage(returnTo).then(read)).rejects.toBe(
        redirectSignal,
      );
      expect(read).not.toHaveBeenCalled();
      expect(redirect).toHaveBeenCalledExactlyOnceWith(
        `/signin-with-chatgpt?return_to=${encodeURIComponent(expectedReturn)}`,
      );
    },
  );
});
