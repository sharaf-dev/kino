# Tasks · Month-End Review

Implement the four P1 stories in the [specification](spec.md) against the [implementation plan](plan.md). The first usable increment is US1. The full November demonstration also needs US2–US4.

## Agent assignment and ownership

The orchestrator assigns independent work to implementers with disjoint file ownership. Each implementer checks the acceptance criterion locally, fixes failures, records the observed result and makes one task-ID commit. Build and deploy at the end of each feature phase, then record its hosted check. Use focused checks and the labelled Promptfoo evaluation for model-assisted work. [Constitution](../../.specify/memory/constitution.md)

- **API** means [review-api.md](contracts/review-api.md). Every route and component consumes these scoped requests, DTOs and errors. Route names below resolve relative to `web/app/api/reviews/[companyId]/[period]/`; each endpoint owns its `route.ts`. Dynamic segments such as `{id}` map to `[id]`. The line-detail GET and PATCH share one file and have an explicit ordering dependency.
- **Rules** means [review-rules.md](contracts/review-rules.md). Use it for all import, proof, matching, queue, sample and export decisions. **Model** means [data-model.md](data-model.md). Use it for every persisted field, scoped key, revision and state transition. Read [research](research.md) for runtime choices and the [quickstart](quickstart.md) for the implementer's evidence procedure.
- **F** means T001–T006 are approved. After F, start any task whose own dependencies are complete, including tasks from later stories. **[P]** marks work that can run alongside other ready assignments. Integration owners alone edit the shared review page. File paths identify ownership; sibling filenames are relative to the first file's directory unless qualified.
- Use typed synthetic snapshots or seeded local D1 rows for focused verification before a dependent route or view exists. Keep unfinished actions out of the deployed page until their integration task. If a frozen interface changes, the orchestrator sequences the contract update and informs affected agents.

## Phase 1 · Setup · freeze independent inputs

Provide versioned interfaces, representative inputs and hosted bindings. Each task can start immediately.

- [X] T001 [P] **Shared API and component contracts** in `web/src/review/contract.ts`. Translate the API examples into typed snapshots, scoped commands, errors, reader/matcher and draft ports, component props and mutation receipts. Freeze handlers for parse/extract/recompute, revision invalidation and current/superseded file reads. Export small typed synthetic empty, pending, open and signed example snapshots for independently developing the views.
  **Requires** none. **Verify** Compile the examples and compare every operation with the API contract.

- [X] T002 [P] **Synthetic answer keys** in `web/examples/month-end-review/manifest.json`. Prepare separately labelled raw and preprocessed manifests and their synthetic originals under this directory. Include known types, amounts, field confidence cases, allocations, absences, all four warnings and all seeded decisions. Reconcile the seed's Soon Lee invoice with its actual synthetic bytes. Preserve the source ZIP.
  **Requires** none. **Verify** Inspect manifest-to-byte digests and confirm the 38/48 seed, 38/41 archive and separate approximately 40/50 performance corpus against Rules.

- [ ] T003 [P] **Sites storage and model configuration** in `web/.openai/hosting.json`. Enable BUCKET alongside DB. Own binding declarations in `web/cloudflare-env.d.ts` and document the server-only model credential and chosen model setting in `web/README.md`. Provision via the existing Site’s supported secret mechanism without logging values.
  **Requires** none. **Verify** Inspect the built Worker config and verify a disposable private object round trip and presence-only model configuration in hosted preview.

## Phase 2 · Foundations · shared prerequisites

Deliver shared persistence and evaluation infrastructure before story implementation. Verify on a migrated copy of Initial Setup.

- [X] T004 [P] **Additive data schema** in `web/db/schema.ts`. Own `web/drizzle/` migration SQL, journal and snapshots. Implement scope FKs, unique keys and indexes for every record in the model. Keep existing profiles, selections, summary and login data compatible.
  **Requires** T001. **Verify** Apply the migration over Initial Setup data. Inspect constraints and attempt a duplicate scope/slot or ordinal in disposable D1.
  **Schema citations.** In the following field list each identifier resolves to the like-named row and field in [data-model.md, Keys and records](data-model.md#keys-and-records). Apply its scope, types, uniqueness and lifecycle rules alongside the publication guards in T005.
  - `Review month.scope`, `Review month.revision`, `Review month.current statement generation`, `Review month.current statement file ID`, `Review month.source`, `Review month.opening and closing balances`, `Review month.signed time`, `Review month.accountant identifier`.
  - `File version.ID`, `File version.scope`, `File version.kind`, `File version.logical slot ID`, `File version.version`, `File version.original filename`, `File version.verified MIME`, `File version.bytes`, `File version.SHA-256`, `File version.opaque unique R2 key`, `File version.storage state`, `File version.predecessor`, `File version.created time`.
  - `Upload operation.scoped idempotency key`, `Upload operation.payload fingerprint`, `Upload operation.operation type`, `Upload operation.target slot`, `Upload operation.expected predecessor or generation`, `Upload operation.batch/item ID`, `Upload operation.staged object ID`, `Upload operation.operation state`, `Upload operation.result`.
  - `Bank line.generation`, `Bank line.ID`, `Bank line.ordinal`, `Bank line.date`, `Bank line.description`, `Bank line.reference`, `Bank line.money in/out`, `Bank line.running balance`, `Bank line.party key`, `Bank line.accounting category`, `Bank line.proof state`, `Bank line.proof explanation`, `Bank line.open review category`.
  - `Proof reading.file version ID`, `Proof reading.reading revision`, `Proof reading.proposed type`, `Proof reading.party`, `Proof reading.date`, `Proof reading.total`, `Proof reading.document number`, `Proof reading.signature`, `Proof reading.per-field confidence`, `Proof reading.readability`, `Proof reading.eligibility reason`, `Proof reading.extraction schema/model version`.
  - `Check job.ID`, `Check job.kind`, `Check job.input generation`, `Check job.file version`, `Check job.status`, `Check job.attempt`, `Check job.lease token`, `Check job.expiry`, `Check job.last safe failure code`, `Check job.timestamps`.
  - `Evidence allocation.current generation`, `Evidence allocation.line ID`, `Evidence allocation.proof version ID`, `Evidence allocation.allocated positive sen`, `Evidence allocation.origin`.
  - `Warning and decision.warning code`, `Warning and decision.explanation`, `Warning and decision.input basis`, `Warning and decision.action`, `Warning and decision.verification reference or note`, `Warning and decision.assumption`, `Warning and decision.category`, `Warning and decision.actor`, `Warning and decision.time`, `Warning and decision.basis fingerprint`, `Warning and decision.active/superseded indication`.
  - `Client draft and items.generation`, `Client draft and items.version`, `Client draft and items.status`, `Client draft and items.line ID`, `Client draft and items.order`, `Client draft and items.question`, `Client draft and items.identifying details`, `Client draft and items.requested action`.
  - `Sign-off.scope`, `Sign-off.generation`, `Sign-off.checked revision`, `Sign-off.time`, `Sign-off.accountant`.

- [X] T005 **Scoped mutation and job infrastructure** in `web/src/server/review/guard.ts`. Own sibling `jobs.ts`. Reuse the Kino session and same-origin guards, private reads and non-disclosing errors. Provide transaction-aborting revision/generation/unsigned guards, operation replay, summary projection writes and expiring job leases. Allow independent domain handlers to claim and complete jobs by kind.
  **Requires** T004. **Verify** Replay a mutation and race two claims in local D1. Verify one publication, one lease, correct summary and rejection of a signed or stale write.

- [X] T006 [P] **Versioned model evaluation runner** in `web/evals/month-end-review/promptfooconfig.yaml`. Own this evaluation directory. Expose a Promptfoo provider adapter taking the production reader or matcher port and the labelled manifest. Report document types, extracted fields, exact line assignments, absent-proof false matches and planted/false warnings. Keep model credentials out of evidence.
  **Requires** T001, T002. **Verify** Run a labelled fixture through the assertion layer with a deliberate wrong assignment and inspect the failing result. Reuse this runner in model-affecting tasks before approval.

## Phase 3 · US1 · Start a month and upload its records (P1)

In a fresh synthetic company-month, upload proof first, import and replace a statement, and reopen the originals in another session. Invalid input and failed retries must preserve existing records.

- [X] T007 [P] [US1] **Statement reader and template** in `web/src/server/review/statement-parser.ts`. Own `statement-pdf.ts`, `web/package.json`, `web/package-lock.json` if a Worker-compatible parser is required, and the statement-template route. Parse CSV and positioned selectable PDF text into one CIMB row validator. Reconcile chronological rows and opening/closing balances in sen; identify invalid row/field and guide unsupported scans to the template.
  **Requires** F. **Verify** Import the synthetic CSV and multipage PDF in built Worker preview; alter a balance and submit a scan to verify both errors.

- [X] T008 [P] [US1] **Private original intake** in `web/src/server/review/files.ts`. Own batches, uploads, operations/{id} read, and files/{versionId}/original routes. Reserve an entire batch atomically, enforce 60 current slots, fingerprint replays, verify MIME and R2 bytes, persist current/version history and enqueue parse/extract. Stage statements without publishing rows. Recover interrupted finalization and remove only abandoned staging objects.
  **Requires** F. **Verify** Interrupt a replacement before publication, retry it and retrieve both versions. Race two near-cap batches and request an original under the wrong scope.

- [ ] T009 [P] [US1] **Proof reading and retry** in `web/src/server/review/proof-reader.ts`. Own `extract-job.ts` and files/{versionId}/retry route. Use server-side Responses Structured Outputs for all eight types, normalized fields and per-field confidence. Calibrate the low-confidence threshold from the answer key. Distinguish unreadable input from provider failure. Retry the same durable version, persist verified fields and queue recomputation.
  **Requires** F. **Verify** Run the labelled reader evaluation, interrupt a stored proof check, retry after recovery, and verify the slot and original digest are identical.

- [X] T010 [P] [US1] **Month snapshot and period selection** in `web/src/server/review/snapshot.ts`. Own review root GET and `web/app/api/reviews/selection/route.ts`. Read one coherent revision, all row/tile projections, files/history, progress and allowed actions. Derive scope from the session. Persist period against the expected selected company and preserve existing company-only callers.
  **Requires** F. **Verify** Read empty and populated synthetic scopes, change the company in another tab and verify stale period selection cannot switch it back.

- [X] T011 [P] [US1] **Upload controls** in `web/src/ui/review/UploadPanel.tsx`. Own `UploadPanel.module.css`. Implement separate intake paths, CSV template, synthetic-only notice, batch progress, error/retry, inspection, same-slot replacement and confirmation/cancel, keyboard focus return and reduced-motion status. Show current and historical originals, extracted fields, confidence and set-aside reasons.
  **Requires** F. **Verify** Exercise the component with the shared snapshots and command callbacks, including mixed transfer outcomes and a failed extraction.

- [X] T012 [P] [US1] **Publish reconciled statements** in `web/src/server/review/statement-job.ts`. Own operations/{id}/confirm and /cancel routes. Publish a valid first statement or stage a confirmed replacement, guard revision, clear replaced generation's decisions/draft/responses and enqueue rechecks on retained proof. Keep old work visible on validation failure or cancellation.
  **Requires** T007, T008. **Verify** Stage, cancel and then confirm a valid replacement, checking retained proofs and the active generation before and after.

- [X] T013 [P] [US1] **Processing progress and resume** in `web/src/server/review/advance.ts`. Own checks/advance route and `web/src/ui/review/useReviewProgress.ts`. Dispatch bounded parse/extract work using leases, expose explicit provisional recompute status until the matcher is registered, and return progress per file. Back off while leased and resume the original scope on reopen.
  **Requires** T009, T012. **Verify** Close and reopen during a mixed batch, simulate lease expiry and confirm results publish once into the originating month.

- [X] T014 [US1] **Deliver upload workflow** in `web/app/(workspace)/month-end-review/page.tsx`. Own `web/src/ui/review/ReviewPage.tsx` and `web/src/ui/review/client.ts`. Compose with WorkspaceProvider, scoped API client and separate month/year controls, initial zero counts, current company/CIMB context and the upload panel. Discard stale responses on switches and expose only ready actions.
  **Requires** T010, T011, T013. **Verify** From the deployed page import proof before a statement, reconcile a statement, retry a failed proof and retrieve originals in a second session.

## Phase 4 · US2 · Understand completeness and investigate exceptions (P1)

Using the preprocessed scoped sample, verify both summary cards, category counts and all five open rows. Inspect evidence and distinguish an ambiguous or partial match from a fully supported line.

- [X] T015 [P] [US2] **Evidence allocation engine** in `web/src/server/review/allocate.ts`. Implement eligibility, duplicate representatives, party/date/amount windows, pooled invoices, instalments, manual reservations and bounded ambiguity handling per Rules. Return linked amounts, candidates and reasons. Keep set-aside documents inspectable.
  **Requires** F. **Verify** Run labelled assignment evaluation including inclusive boundaries, ambiguous equal candidates, insufficient proof and no double allocation.

- [X] T016 [P] [US2] **Warnings, queue and counters** in `web/src/server/review/classify-lines.ts`. Implement four warning predicates, open category precedence, evidence basis invalidation, fallback choices, overlap-aware tile counts and completeness. Use typed allocation outputs from the contract.
  **Requires** F. **Verify** Feed labelled rows through the evaluator. Verify duplicate pair, mismatch, unsigned/large payment, one count per open row, and independent ATM/fee behavior.

- [X] T017 [P] [US2] **Preprocessed November loader** in `web/src/server/review/sample.ts`. Own sample route. Stage versioned synthetic originals and D1 snapshot from T002, then atomically publish the exact preprocessed state. Allow only unsigned primary November 2026 with revision-checked confirmation before replacing occupied data. Handle retry without orphaned visible records.
  **Requires** F. **Verify** Disable the model and load in a disposable primary November scope. Verify every oracle row, all 48 originals, cancellation and rejection in another month.

- [X] T018 [P] [US2] **Completeness and queue view** in `web/src/ui/review/ReviewQueue.tsx`. Own `ReviewQueue.module.css`. Build the green completeness panel, clickable Clear and Needs attention cards, default queue, open-first all-transactions table, category filters, search and result count. Keep the month badge stable and Review as sole row action.
  **Requires** F. **Verify** Use the typed November data to check overlapping tiles, all five open rows, search and keyboard selection.

- [X] T019 [P] [US2] **Evidence inspection** in `web/src/ui/review/LineReview.tsx`. Own `LineReview.module.css`, `web/src/server/review/line-detail.ts` and line-detail GET. Show statement context, proof amounts, original links, candidates, confidence, all warnings and fallback evidence. Provide a composition slot for US4 editing, with focus return to Review.
  **Requires** F. **Verify** Inspect the partial marketplace payout and ambiguous candidates in a seeded month; check scoped original access and keyboard return.

- [X] T020 [US2] **Publish live matches** in `web/src/server/review/recompute.ts`. Register recompute in `web/src/server/review/advance.ts` after T013. Atomically publish allocations, warnings, affected decision validity, provisional/settled state and the updated summary for the current generation. Handle late worker results.
  **Requires** T013, T015, T016. **Verify** Change proof during recompute and verify stale results cannot replace new counts. Run the combined labelled assignment and warning evaluation.

- [X] T021 [US2] **Deliver review queue and sample** in `web/src/ui/review/ReviewPage.tsx`. Compose queue, inspect dialog and confirmed sample load into the page. Use the frozen client interfaces and refresh on revision change. Apply FR-023 focus, loading and selection cues.
  **Requires** T014, T017, T018, T019, T020. **Verify** Load November offline from model service. Check 38 total, 33 clear, five open, 87% complete and tile counts 33/3/2/1 against the live UI.

## Phase 5 · US3 · Prepare a specific client request (P1)

Starting with seeded open rows, edit and save one question, remove another, reopen the draft and inspect the latest email. A resolved question keeps its saved wording and is excluded from the handoff.

- [X] T022 [P] [US3] **Grounded request suggestions** in `web/src/server/review/request-suggestions.ts`. Own draft/suggest route. Generate structured questions only for scoped open IDs, preserving immutable identifying details and grouping. Validate model output and provide an editable grounded fallback.
  **Requires** F. **Verify** For missing, flagged and payment-purpose rows inspect proposed questions with model available and unavailable; reject foreign IDs.

- [X] T023 [P] [US3] **Saved drafts and email handoff** in `web/src/server/review/drafts.ts`. Own draft GET/PUT and draft/email-preview routes. Persist ordered items, retain resolved wording and derive status at read/handoff. Validate latest edits, identifiers, unrelated links and blank questions, compose approved guidance and exact safety footer, and suppress resolved items. Use current contact or blank To. Preserve Not sent.
  **Requires** F. **Verify** Save edited items, resolve one through seeded state, preview email, then resolve all. Verify filtered text, empty handoff, persisted edits and unchanged review decisions.

- [X] T024 [P] [US3] **Client request drawer** in `web/src/ui/review/RequestDrawer.tsx`. Own `RequestDrawer.module.css`. Build grouped right drawer, add/remove controls, inline validation, Save and encoded mailto from latest validated content, Already resolved state, disabled WhatsApp and no-outstanding explanation. Return focus on close.
  **Requires** F. **Verify** Use command callbacks to edit and remove questions, save/reopen and inspect the exact email link, including blank recipient.

- [X] T025 [US3] **Deliver request workflow** in `web/src/ui/review/ReviewPage.tsx`. Wire the purple/pink Draft/View action, drawer and scoped commands. Keep the latest edits through validation errors and refresh saved status when switching scopes.
  **Requires** T021, T022, T023, T024. **Verify** From the live queue edit, save, reopen in a second session and inspect the email composer. Verify Kino still displays Not sent.

## Phase 6 · US4 · Decide exceptions, sign off and export (P1)

Starting with a seeded queue, exercise all decision types. Sign-off must reject pending checks or open rows. After closure, verify inspection, lock enforcement and the full CSV in another session.

- [X] T026 [P] [US4] **Evidence and decision writes** in `web/src/server/review/decisions.ts`. Own line PATCH handler and lines/{lineId}/links route. Implement manual allocation replacement, unlink and automatic reset, category/note-only edits, Resolve/Dismiss/Record assumption, history and evidence-dependent reopening. Enqueue guarded recomputation with provisional counts.
  **Requires** T015, T016, T019. **Verify** Review paired payments and reject excess allocations. Try note-only, invalid decision, and each valid outcome, then replace proof and verify only affected decisions reopen.

- [X] T027 [P] [US4] **Review editor and assumptions** in `web/src/ui/review/DecisionEditor.tsx`. Own `AssumptionsList.tsx` beside the editor. Implement category selection, candidate linking/unlink/auto, verification notes, fallback choices, resolve/dismiss/assume actions and consolidated assumptions for client agreement. Support read-only inspection after closure.
  **Requires** F. **Verify** Use the shared open/signed props to exercise validations, link restoration and persisted assumptions without editing signed rows.

- [X] T028 [P] [US4] **CSV export** in `web/src/server/review/export.ts`. Own export.csv route. Read the complete active generation in source order, aggregate multiple proof values per line, emit Excel-readable decimal RM, the eleven required headers, flags, reasons and unsigned/signed statuses. Escape untrusted text and CSV delimiters.
  **Requires** F. **Verify** Download from a filtered snapshot with quoted text and multiple proofs. Inspect all 38 rows, column order, fee, assumption, dismissed and open statuses.

- [X] T029 [P] [US4] **Atomic sign-off** in `web/src/server/review/sign-off.ts`. Own sign-off route. Recheck explicit confirmation, revision, populated statement, unsettled uploads/jobs and unique open count in one guarded write. Enforce lock/replay semantics from foundation across commands.
  **Requires** T020, T023, T026. **Verify** Race a confirmation against another tab's upload or draft edit and a worker completion. Verify either the mutation precedes eligibility checking or sign-off prevents its publication.

- [X] T030 [US4] **Deliver decision and closure controls** in `web/src/ui/review/ReviewPage.tsx`. Mount the editor in the line-review slot, assumptions list, export and confirmed sign-off actions. Re-read allowed actions after changes. Keep inspection and download available after sign-off and refresh stale confirmation state.
  **Requires** T025, T026, T027, T028, T029. **Verify** Close five seeded exceptions, confirm sign-off, reopen from another browser, attempt a write and export all 38 rows/11 columns.

## Phase 7 · Polish and cross-cutting acceptance

Verify the integrated feature against its six measurable outcomes and retain evidence for handoff.

- [ ] T031 **Record feature acceptance** in `specs/002-month-end-review/quickstart.md`. Append observed SC-001–006 evidence following the existing quickstart. Time a fresh import, run labelled Promptfoo on production logic, record false positives and false matches separately, conduct five representative walkthroughs, inspect Excel and compare hosted original hashes across sessions. Use disposable synthetic states for destructive checks.
  **Requires** T030. **Verify** Report observed numerators, denominators, time, build/commit and hosted result. Mark unavailable measurements pending; close only once criteria pass.

## Dependencies and parallel dispatch

| Story | Examples of independent assignments once F is complete | Join for deployed capability |
| --- | --- | --- |
| US1 | T007 parses statements, T008 persists originals, T009 reads proof, T010 serves scope and T011 builds upload controls. Each uses the frozen contract. | T012 and T013 connect intake and processing. T014 exposes the first usable upload flow. |
| US2 | T015, T016, T017, T018 and T019 can all begin during US1. Keep allocation, warning rules, sample seed, table and inspector in distinct files. | T020 joins the two live rule engines with job advancement. T021 integrates after the upload page. |
| US3 | T022, T023 and T024 independently build suggestions, draft persistence/preview and drawer UI against seeded open rows. | T025 mounts them after T021. Its backend and UI tasks can finish before US2 integration. |
| US4 | T027 and T028 can start at F. T026 can run alongside them once the line GET and rule modules land. | T029 confirms write safety and T030 exposes closure after the prior page integration. |

Shared writes are serialized: T013 → T020 for job dispatch, T019 → T026 for the detail handler, and T014 → T021 → T025 → T030 for page composition. T004 owns all migration metadata. T007 owns any app dependency/lockfile edits; keep the evaluation tooling in its own directory. The orchestrator coordinates integration, records task status centrally and deploys at phase boundaries.

## Implementation strategy

Start T001, T002 and T003 together. Start T004 once T001 lands, T006 once T001 and T002 land, and T005 after T004. After F, prioritize the US1 upload path and use free slots for the November sample, matcher or request drawer. Release US1 first, demonstrate US2 from the deterministic November fixture, then deliver US3 email preparation and US4 closure. Measure live import accuracy and timing separately from the preprocessed demonstration. T031 records the final evidence.


## Implementation evidence

- T001 · 3b58cb0. TypeScript check passed. Independent review confirmed four typed snapshots and the warnings and decision basis on matcher results. Included in Site version 5.
- T003 · 719bd8c. Fresh Worker build declares DB and BUCKET. Site version 5 deployed successfully with KINO_REVIEW_MODEL. T008 subsequently verified the hosted private-original round trip. Provisioning OPENAI_API_KEY remains pending.
- T002 · a8296bb. Independent review compared archived originals against the source ZIP, verified digests and byte sizes, and confirmed the 38/48, 38/41 and 40/50 datasets.
- T004 · aa14db4. Disposable Miniflare D1 preserved prior records and rejected invalid amounts, cross-scope references and duplicate slots/ordinals. Site version 6 succeeded. The hosted D1 overview lists all 15 new review tables and all five existing tables.
- T006 · e1edd0b. Promptfoo 0.127.0 passed the 40/40 synthetic control and rejected a planted absent-proof assignment at 39/40. Live model accuracy remains an independent acceptance item.
- T005 · 31a1426. Miniflare D1 verified replay, expired lease recovery, failed extraction/recompute retries, summary projection and signed/stale write rejection. Deployed in Site version 7.
- T007 · b40eef1. The built Worker read the archive CSV and multipage selectable PDF. Incorrect balances, scans and financial rows with missing dates were rejected. Site version 8 deployed. Authenticated hosted template download returned 200 with the six specified columns and private caching.
- T011 · e5d01bb. Focused UI checks verified mixed transfers, same-slot replacement, refreshed confirmation after a stale revision and focus return when a month locks. Deployed source in Site version 9. T014 mounts the panel on the review page.
- T008 · 4dc5b50. Site version 10 deployed. A synthetic original in primary/2098-11 downloaded with its exact hash in a second authorized session. Anonymous access returned 401 and a different period returned 404. T003 storage verification is complete. The current Worker accepts originals up to 16 MiB per file to bound multipart and model-input buffering.
- T009 · d7d0e1a. Site version 11 deployed. Built Worker verified durable provider failure, an idempotent retry and same-original recovery with a controlled response. The 50-file real reader evaluation had no API key. Live accuracy and calibration of the provisional 0.85 threshold remain pending.
- T010 · f62d177. Hosted D1 in Site version 12 returned one proof and one pending check for the verification month and zero for the adjacent month. Both empty statements blocked sign-off. Local selection verification rejected a stale company update.
- T012 / T013 · d78bfbc and 4f41e80. Miniflare verified reconciled statement publication, replacement rollback, cross-scope isolation, resume after lease expiry and five singly processed proofs under concurrent polling.
- T015 · c977cc8. Labelled readings produced 40/40 exact assignments, including zero absent-proof false matches. Manual duplicate representative and conflict checks passed.
- T017 · 414041b. The private fixture loaded with the model offline. D1/R2 verification covered all 38 lines, 49 original digests, confirmation, replay and the 33/3/2/1 tile counts.
- T027 · Open and signed decision views and the grouped assumption rendered from the shared snapshots. TypeScript passed.
- T014 · a997101. Phase US1 deployed as Site version 13. Hosted Chrome opened the upload screen. A disposable month reconciled its statement to RM950.00 and two deliberately blank proofs were retained. Original hashes for all three files matched in a second session.
- T016 / T020 · db44ff3 and 783652f. The production matcher with labelled readings detected all six planted warning instances across four rule types. No clean line was falsely flagged. Local Worker checks rejected stale recompute publication.
- T018 / T019 / T021 · 58a5c70, eaec86a and 3ba6ff8. Phase US2 deployed as version 14. The previously empty hosted demo loaded 38 transactions and 49 private originals. Its summary matches the full November oracle. Hosted Chrome opened and dismissed the transaction dialog.
- T022–T025 · 4bf7f46, e9e411d, 2499f4f and 9ba645e. Focused checks verified grounded fallback suggestions, ordered persisted questions, URL and blank-item validation, encoded email and keyboard focus return.
- T026 / T028–T030 · 65b4889, fa88efb, 05f4711, 6df97c3 and 70b9735. A built disposable Worker rejected early sign-off, closed the five sample exceptions, exported the 38-row/11-column CSV and reopened only the affected decision after proof replacement in an unsigned month.
- Phase US3 · version 15. Hosted QA verified the saved request and latest email preview. Phase US4 · version 16. Excel opened the signed sample export at A1:K39. See the [acceptance record](quickstart.md#observed-acceptance--5-december-2026) for completed checks and outstanding measurements.
