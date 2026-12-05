export function accessStatus(user, designatedId) {
  if (!user?.userId) return 401;
  return designatedId && user.userId === designatedId ? 200 : 403;
}

export function canMutate(request) {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin") return false;
  if (origin) return origin === new URL(request.url).origin;
  return fetchSite === "same-origin";
}

export function privateJson(data, status = 200, headers) {
  const response = Response.json(data, { status, headers });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

const contractErrors = new Set([400, 401, 403, 404, 409, 415, 429, 502, 503, 504]);

export function routeFailure(error) {
  if (!contractErrors.has(error?.status) || typeof error.message !== "string") {
    return privateJson({ error: "Kino could not complete this request." }, 500);
  }
  const retry = error.retryAfterSeconds;
  const headers = Number.isInteger(retry) && retry > 0 ? { "Retry-After": String(retry) } : undefined;
  return privateJson({ error: error.message }, error.status, headers);
}
