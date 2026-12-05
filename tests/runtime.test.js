import assert from "node:assert/strict";
import test from "node:test";
import { accessStatus, canMutate, privateJson, routeFailure } from "../backend/http-policy.js";

test("only the configured stable account may use the workspace", () => {
  assert.equal(accessStatus(null, "accountant"), 401);
  assert.equal(accessStatus({ userId: "other", email: "accountant" }, "accountant"), 403);
  assert.equal(accessStatus({ userId: "accountant" }, ""), 403);
  assert.equal(accessStatus({ userId: "accountant" }, "accountant"), 200);
});

test("mutations require browser same-origin evidence", () => {
  const request = (headers) => new Request("http://127.0.0.1:5173/api/workspace", { method: "POST", headers });
  assert.ok(canMutate(request({ origin: "http://127.0.0.1:5173" })));
  assert.ok(canMutate(request({ "sec-fetch-site": "same-origin" })));
  assert.ok(!canMutate(request({ origin: "http://localhost:5173", "sec-fetch-site": "same-origin" })));
  assert.ok(!canMutate(request({ origin: "http://127.0.0.1:5173", "sec-fetch-site": "cross-site" })));
  assert.ok(!canMutate(request({})));
});

test("responses disable caching and unexpected failures hide internal details", async () => {
  const result = privateJson({ ok: true });
  assert.equal(result.headers.get("cache-control"), "private, no-store");
  const unexpected = routeFailure(new Error("some secret internal details"));
  assert.equal(unexpected.status, 500);
  assert.deepEqual(await unexpected.json(), { error: "Kino could not complete this request." });
  const rateLimit = routeFailure(Object.assign(new Error("Please retry."), { status: 429, retryAfterSeconds: 15 }));
  assert.equal(rateLimit.status, 429);
  assert.equal(rateLimit.headers.get("retry-after"), "15");
  assert.deepEqual(await rateLimit.json(), { error: "Please retry." });
});
