import { describe, expect, it, vi } from "vitest";
import { makeSnapshot } from "../../workspace/testing/snapshot";
import { createWorkspaceClient } from "./client";

const profile = { name: "Demo Studio", contactName: "Jo Lee", email: null, phone: null };
const id = "7538b9ca-c33c-4b38-a09e-6c2353df85c9";
const snapshot = makeSnapshot();

describe("workspace client", () => {
  it("calls all four same-origin URLs with the specified body shapes", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (_url, init) =>
      Response.json(snapshot, { status: init?.method === "POST" ? 201 : 200 }),
    );
    const client = createWorkspaceClient(fetcher);
    const success = { ok: true, snapshot };

    const company = { ...profile, id, ownerId: "private", version: 1 };

    expect(await client.read()).toEqual(success);
    expect(await client.create(id, company)).toEqual(success);
    expect(await client.edit(id, 2, company)).toEqual(success);
    expect(await client.select("meranti")).toEqual(success);

    const options = {
      mode: "same-origin",
      credentials: "same-origin",
      cache: "no-store",
    };
    const headers = { Accept: "application/json", "Content-Type": "application/json" };
    expect(fetcher.mock.calls).toEqual([
      ["/api/workspace", {
        ...options, method: "GET", headers: { Accept: "application/json" },
      }],
      ["/api/companies", {
        ...options, method: "POST", headers, body: JSON.stringify({ ...profile, id }),
      }],
      [`/api/companies/${id}`, {
        ...options, method: "PATCH", headers, body: JSON.stringify({ ...profile, version: 2 }),
      }],
      ["/api/workspace/selection", {
        ...options, method: "PATCH", headers, body: JSON.stringify({ companyId: "meranti" }),
      }],
    ]);
  });

  it("encodes a route segment before issuing an edit", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(snapshot));

    await createWorkspaceClient(fetcher).edit("company/?query#hash", 1, profile);

    expect(fetcher).toHaveBeenCalledWith("/api/companies/company%2F%3Fquery%23hash", expect.anything());
  });

  it.each([
    [400, "BAD_REQUEST"],
    [401, "SIGN_IN_REQUIRED"],
    [403, "ACCESS_DENIED"],
    [404, "COMPANY_NOT_FOUND"],
    [409, "STALE_PROFILE"],
    [415, "UNSUPPORTED_MEDIA_TYPE"],
    [503, "WORKSPACE_UNAVAILABLE"],
  ])("maps HTTP %i to %s", async (status, code) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ error: { code } }, { status }));

    expect(await createWorkspaceClient(fetcher).read()).toEqual({ ok: false, error: { code } });
  });

  it("uses 401 status even if ingress returns HTML", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response("<html></html>", { status: 401 }));

    expect(await createWorkspaceClient(fetcher).read()).toEqual({
      ok: false, error: { code: "SIGN_IN_REQUIRED" },
    });
  });

  it("preserves server validation errors", async () => {
    const error = { code: "INVALID_FIELDS", fields: { email: "Enter one valid email address." } };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ error }, { status: 422 }));

    expect(await createWorkspaceClient(fetcher).create(id, profile)).toEqual({ ok: false, error });
  });

  it("reports unavailable for invalid responses or network failures", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("not JSON"))
      .mockResolvedValueOnce(Response.json({ companies: [] }))
      .mockResolvedValueOnce(Response.json({ error: { code: "INVALID_FIELDS" } }, { status: 422 }))
      .mockRejectedValueOnce(new TypeError("network"));
    const client = createWorkspaceClient(fetcher);
    const unavailable = { ok: false, error: { code: "WORKSPACE_UNAVAILABLE" } };

    expect(await client.read()).toEqual(unavailable);
    expect(await client.read()).toEqual(unavailable);
    expect(await client.create(id, profile)).toEqual(unavailable);
    expect(await client.select("primary")).toEqual(unavailable);
  });
});
