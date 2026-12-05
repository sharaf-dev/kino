import { beforeEach, describe, expect, it, vi } from "vitest";
import { authenticate, revokeSession } from "../../../src/server/session";
import { POST as login } from "./login/route";
import { POST as logout } from "./logout/route";

vi.mock("../../../src/server/session", () => ({
  authenticate: vi.fn(),
  revokeSession: vi.fn(),
  SESSION_COOKIE_NAME: "kino_session",
  SESSION_TTL_SECONDS: 28800,
}));

const site = "https://kino.example";
const token = "ab".repeat(32);

function submitLogin({
  url = site,
  origin = url,
  form = new URLSearchParams({ username: "accountant", password: "test-password", returnTo: "/company-setup" }),
  headers = {},
}: {
  url?: string;
  origin?: string;
  form?: URLSearchParams | string;
  headers?: Record<string, string>;
} = {}) {
  return login(new Request(`${url}/api/auth/login`, {
    method: "POST", body: form, headers: { origin, ...headers },
  }));
}

function submitLogout(origin = site, cookie = `other=value; kino_session=${token}`) {
  return logout(new Request(`${site}/api/auth/logout`, {
    method: "POST", headers: { origin, cookie },
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(authenticate).mockResolvedValue({ status: "ok", token });
  vi.mocked(revokeSession).mockResolvedValue(undefined);
});

describe("sign in", () => {
  it("uses the host client key, redirects to the allowed workspace and sets a host-only session cookie", async () => {
    const response = await submitLogin({ headers: {
      "cf-connecting-ip": "192.0.2.10",
      "x-forwarded-for": "192.0.2.11",
    } });
    expect(authenticate).toHaveBeenCalledExactlyOnceWith("accountant", "test-password", "192.0.2.10");
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/company-setup");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("set-cookie")).toBe(
      `kino_session=${token}; Max-Age=28800; Path=/; HttpOnly; SameSite=Lax; Secure`,
    );
  });

  it("falls back to the default route and shared limiter when an unsafe return path is supplied", async () => {
    const response = await submitLogin({
      url: "http://127.0.0.1:4173",
      form: new URLSearchParams({ username: "user", password: "password", returnTo: "//example.net/" }),
      headers: { "x-forwarded-for": "192.0.2.11" },
    });
    expect(authenticate).toHaveBeenCalledExactlyOnceWith("user", "password", "shared");
    expect(response.headers.get("location")).toBe("/month-end-review");
    expect(response.headers.get("set-cookie")).toBe(
      `kino_session=${token}; Max-Age=28800; Path=/; HttpOnly; SameSite=Lax`,
    );
  });

  it.each([
    ["invalid", "credentials"],
    ["limited", "limited"],
    ["unavailable", "unavailable"],
  ] as const)("returns a bounded generic form error for %s", async (status, error) => {
    vi.mocked(authenticate).mockResolvedValue({ status });
    const response = await submitLogin();
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`/login?returnTo=%2Fcompany-setup&error=${error}`);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.has("set-cookie")).toBe(false);
    expect(await response.text()).toBe("");
  });

  it("rejects cross-origin and missing origins, unsupported media and oversized forms before authentication", async () => {
    const responses = await Promise.all([
      submitLogin({ origin: "https://other.example" }),
      login(new Request(`${site}/api/auth/login`, { method: "POST" })),
      submitLogin({ form: "username=user&password=test" }),
      submitLogin({ form: new URLSearchParams({ username: "user", password: "x".repeat(4096) }) }),
    ]);
    expect(responses.map((response) => response.status)).toEqual([403, 403, 415, 400]);
    for (const response of responses) {
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.has("set-cookie")).toBe(false);
    }
    expect(authenticate).not.toHaveBeenCalled();
  });
});

describe("sign out", () => {
  it("revokes the submitted session, clears the cookie and redirects to login", async () => {
    const response = await submitLogout();
    expect(revokeSession).toHaveBeenCalledExactlyOnceWith(token);
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/login");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("set-cookie")).toBe("kino_session=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax; Secure");
  });

  it("reads the exact session cookie without reconstructing a request with a streamed POST body", async () => {
    const init = {
      method: "POST",
      duplex: "half",
      headers: { origin: site, cookie: `old_kino_session=ignored; kino_session=${token}; kino_session_extra=ignored` },
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("submit=logout"));
          controller.close();
        },
      }),
    };
    const request = new Request(`${site}/api/auth/logout`, init);
    // A request with a locked body cannot be wrapped in a new Request.
    const reader = request.body!.getReader();
    try {
      const response = await logout(request);
      expect(response.status).toBe(303);
      expect(response.headers.get("location")).toBe("/login");
      expect(revokeSession).toHaveBeenCalledExactlyOnceWith(token);
    } finally {
      reader.releaseLock();
    }
  });

  it("clears the cookie without revocation when no Kino session cookie is supplied", async () => {
    const response = await submitLogout(site, `old_kino_session=${token}`);
    expect(response.status).toBe(303);
    expect(response.headers.get("set-cookie")).toContain("kino_session=; Max-Age=0");
    expect(revokeSession).not.toHaveBeenCalled();
  });

  it("rejects cross-origin logout before revocation", async () => {
    const response = await submitLogout("https://other.example");
    expect(response.status).toBe(403);
    expect(response.headers.has("set-cookie")).toBe(false);
    expect(revokeSession).not.toHaveBeenCalled();
  });

  it("reports failure without clearing the cookie when revocation fails", async () => {
    vi.mocked(revokeSession).mockRejectedValue(new Error("DB unavailable"));
    const response = await submitLogout();
    expect(response.status).toBe(503);
    expect(response.headers.has("set-cookie")).toBe(false);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});
