# Implementation tasks

Use the shared [API contract](contracts/api.md) and [data model](data-model.md) for each task.

- [x] T01 — Runtime and access. The Sites Worker builds from the Next.js routes. Runtime tests cover designated-account access, same-origin writes, and private error responses. The compiled Worker returned 401 to a signed-out caller, 403 to another identity and 200 to the designated synthetic accountant.
- [x] T02 — Workspace, evidence and drafts. Scoped D1 and R2 tests cover imports, original retrieval, stale writes, retry, sign-off and draft preservation. A migration test covers existing workspaces. A 2.25 MB multilingual record verifies that draft writes remain usable across D1’s per-row limit.
- [x] T03 — Grounded assistant. The November answer key exercises all four planted flags, both duplicate rows, their invoice, the related quotation and multi-turn citations. Provider tests cover masking, invalid references, quota errors and redirect handling.
- [x] T04 — Accountant interface. Browser checks cover the floating launcher, imports, editable proposals, replacement statements, concurrent drafts, and selection changes. A separate browser suite exercises the compiled Worker and real local D1/R2 through the entire review and request flow with a simulated outbound provider.

Each task received independent review and its own implementation commit. The [acceptance walkthrough](quickstart.md) records the live-provider result separately.

## NVIDIA developer endpoint

- [x] T05 — Switch the provider and configuration to NVIDIA’s free Nemotron 3.5 Lightning endpoint. Own `backend/assistant/`, `.env.example`, `cloudflare-env.d.ts` and `tests/assistant.test.js`. Follow the [exchange contract](contracts/api.md). Verify the three evidence lookups, valid multi-turn results, correct host and credentials, masking, provider failures and unavailable credentials.
- [x] T06 — Verify the Worker integration. Own `e2e/` and the root README. Update the provider fixture and local setup against the [exchange contract](contracts/api.md). Verify the November workflow through the compiled Worker, with the real application, D1, R2 and scoped original-file routes.

T05 and T06 received independent review. The adapter passed the 48-test unit suite, and the compiled Worker passed its browser check against the NVIDIA fixture. The live results are recorded in the [acceptance walkthrough](quickstart.md).

## Inkling 2 Small

- [x] T07 — Set the default model and its inference parameters in `backend/assistant/` and verify default and explicit model selection in `tests/assistant.test.js`. Use the [provider contract](contracts/api.md).
- [x] T08 — Update the model in the root README and browser fixtures. Verify the compiled Worker and a live CSV import, cited follow-up and edited draft with Inkling.
- [x] T09 — Align Inkling’s provider and workspace deadlines with observed free-endpoint latency. Add a targeted run-lease check and let the live browser test wait for the configured deadline.

T07–T09 received independent review. All 52 unit tests, the Worker build, TypeScript check, four controlled browser scenarios, the compiled Worker fixture, and the live Inkling CSV workflow passed.

## Chat experience

- [x] T10 — Update local guidance and model instructions for a friendly, helpful tone. Check actual help, scope boundaries, neutral draft wording and evidence grounding. Own `backend/assistant/` and `tests/assistant.test.js`.
- [x] T11 — Improve the chat welcome and verify Enter to send, Shift+Enter for a new line, composition safety and Send-button behavior in the browser. Own the chat component and its focused browser test.

T10 and T11 received independent review. All 55 unit tests, the TypeScript check, the Worker build, five browser scenarios including live Inkling, and the separate compiled Worker check passed.

- [x] T12 — Format new chat answers consistently at the assistant response boundary, including local help and grounded model replies. Verify one greeting per message on follow-ups and retries, review summaries opening with findings, and client drafts retaining their wording. See the [chat scenarios](spec.md).
- [x] T13 — Archive the current conversation on evidence revisions using the [workspace contract](data-model.md). Verify sign-in continuity, scope separation, replacement IDs, retry safety and compatibility with existing saved conversations in workspace tests.
- [x] T14 — Show the scoped read-only archive under **Earlier evidence** in the chat panel, with historical privacy previews. Verify in Chromium that revisiting a workspace restores its earlier conversation and active evidence still drives reviews and links.

T12–T14 received independent review. The 59 unit tests cover greetings, historical transcripts, account and workspace isolation, and retries. The compiled Chromium workflow opened the earlier conversation in a fresh authenticated session, verified the historical privacy preview, and checked that new model requests used current evidence.

- [x] T15 — Add one wave to the chat greeting. Independent review, 59 unit tests, the focused Chromium chat check and the compiled Worker browser scenario passed.

## Integration with the signed-in month-end review

- [x] T16 — Adapt the checker's real bank lines, confirmed proof and allocations to masked read-only tools. Restore native IDs only after validating the model's references.
- [x] T17 — Authenticate chat with the main review session. Keep distinct transcripts by accountant, company and month. Guard stale and duplicate runs, retain read-only earlier evidence, and erase the scoped history when a confirmed cleanup clears the month.
- [x] T18 — Mount the floating chat on the existing review page. Open real evidence, edit or deselect proposed questions, preserve saved wording and record the accountant's application when saving the native request.
- [x] T19 — Serve the main application through root startup, build and migration commands. Preserve the original demo’s separate state and explicit legacy commands.
- [x] T20 — Exercise the compiled application through sign-in, November sample, real CSV upload, cited follow-ups, privacy inspection, editable draft and session restoration. Record the provider and results in the [acceptance walkthrough](quickstart.md).
