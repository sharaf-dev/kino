# Runtime decisions

Use the installed Sites Vinext starter’s build integration to generate a Worker entry and Wrangler configuration. Its local tooling provides simulated D1 and R2 and a loopback-only sign-in identity. The Sites dispatch supplies the authenticated user ID in hosted requests. Compare this ID to a server-only designated accountant ID. Missing configuration denies access.

Use D1 conditional writes and batch operations to coordinate retries, revisions, and draft edits. The server loads trusted records and invokes the unchanged deterministic matching rules. Use Responses function calls and structured results for questions requiring evidence. Common help and meeting requests can be answered locally.

References: [D1 database API](https://developers.cloudflare.com/d1/worker-api/d1-database/), [Sites data and connections](https://learn.chatgpt.com/docs/sites/data-and-connections), [Responses function calling](https://developers.openai.com/api/docs/guides/function-calling).
