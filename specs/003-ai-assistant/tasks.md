# Implementation tasks

Use the shared [API contract](contracts/api.md) and [data model](data-model.md) for each task.

- [ ] T01 — Runtime and access. Own package and Worker configuration, local start/build scripts, authorization, app layout/page, and thin API routes. Produce a Sites Worker, correctly deny other identities, and forward only authenticated same-origin operations. Verify with runtime tests and a local build.
- [ ] T02 — Workspace, evidence and drafts. Own backend/workspace.js, supporting workspace modules, database schema/migrations, the shared reference checker, and workspace storage tests. Persist Company, Selection, Workspace, Run and Document under their authorized scope. Prove import, stale writes, retry, conditional draft application, and scoped original retrieval.
- [ ] T03 — Grounded assistant. Own backend/assistant and provider tests. Consume the contract’s workspace snapshot, mask model input, supply three read-only tools, verify citations and return the actual privacy context. Prove scope help, meeting redirection, grounded follow-ups and provider failure.
- [ ] T04 — Accountant interface. Own frontend React components and styles, plus browser verification. Integrate the floating assistant, workspace selection, confirmed imports, reference views, and human-controlled draft editor. Check keyboard/mobile behavior and the complete sample flow.

T01–T04 have disjoint source ownership after the contracts are defined. Integrate each reviewed task separately. Run final cross-task build, HTTP and browser checks before updating PR #1.
