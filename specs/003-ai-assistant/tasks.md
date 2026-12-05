# Implementation tasks

Use the shared [API contract](contracts/api.md) and [data model](data-model.md) for each task.

- [x] T01 — Runtime and access. The Sites Worker builds from the Next.js routes. Runtime tests cover designated-account access, same-origin writes, and private error responses. The compiled Worker returned 401 to a signed-out caller, 403 to another identity and 200 to the designated synthetic accountant.
- [x] T02 — Workspace, evidence and drafts. Scoped D1 and R2 tests cover imports, original retrieval, stale writes, retry, sign-off and draft preservation. A migration test covers existing workspaces. A 2.25 MB multilingual record verifies that draft writes remain usable across D1’s per-row limit.
- [x] T03 — Grounded assistant. The November answer key exercises all four planted flags, both duplicate rows, their invoice, the related quotation and multi-turn citations. Provider tests cover masking, invalid references, quota errors and redirect handling.
- [x] T04 — Accountant interface. Browser checks cover the floating launcher, imports, editable proposals, replacement statements, concurrent drafts, and selection changes. A separate browser suite exercises the compiled Worker and real local D1/R2 through the entire review and request flow with a simulated outbound provider.

Each task received independent review and its own implementation commit. The [acceptance walkthrough](quickstart.md) records the live-provider result separately.
