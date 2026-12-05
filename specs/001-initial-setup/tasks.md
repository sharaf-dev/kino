# Initial Setup implementation tasks

Build the private accountant workspace, Company setup, and the minimal Month-end review landing. All three stories are P1. The first demo milestone is entering the seeded workspace and reaching Company setup. The full Initial Setup release includes adding, editing, switching and resuming.

## Agent assignments

Use the [specification](spec.md), [implementation plan](plan.md) and [constitution](../../.specify/memory/constitution.md) for every task. “API”, “UI”, “model”, “research” and “quickstart” below refer to the [workspace contract](contracts/workspace.md), [interface contract](contracts/interface.md), [data model](data-model.md), [research decisions](research.md) and [validation guide](quickstart.md).

The orchestrator assigns each ready task to a lighter-model implementer and a separate higher-capability reviewer. Give each pair the task ID, prerequisite commit IDs, referenced contracts, owned paths and acceptance check below. Use separate worktrees from a revision containing all prerequisites. Each task owns its listed files and colocated, task-specific tests and styles. Tests use synthetic data. From `web/`, run `npm test -- <test-file>` for the owned unit tests. The scaffold owner supplies that command. Reviewers inspect the diff, rerun checks and return findings to the implementer. After approval the orchestrator integrates one commit per task with its ID, records verification and reviewer approval in the commit body, then marks the checkbox complete. Only the orchestrator edits this checklist.

Tasks marked [P] can run beside another ready task after their prerequisites land. The dependency table controls dispatch across story headings. Use injected ports and fixtures for unit checks. Route contract changes through the orchestrator before assigning affected consumers.

## Phase 1 — Project setup

- [X] T001 Initialize the Sites Vinext starter in `web/`, including `web/package.json`, lockfile, `web/.openai/hosting.json`, root layout and test configuration. Follow research and quickstart. Configure D1 DB, unit-test projects for local D1 and React, and ignore local credentials/state. Remove any starter demo routes that expose data or collide with Kino routes. Verify locked install, a focused unit test in each environment, and a build producing the Worker and DB binding. This task owns shared tool configuration.

## Phase 2 — Shared foundations

- [X] T002 [P] Publish the API DTOs, store and browser action signatures, error types and narrow component props in `web/src/workspace/contract.ts`. Follow API and UI. Include a synthetic snapshot builder in `web/src/workspace/testing/snapshot.ts`. Verify typed fake store and client implementations compile and the fixture serializes to the documented shape without owner IDs. Downstream agents import these exact exports.
- [X] T003 [P] Implement the D1 schema in `web/db/schema.ts`, binding access in `web/db/index.ts`, and generated migrations under `web/drizzle/`. Implement all fields and composite relationships defined in [data-model.md](data-model.md) for `companies.owner_id`, `companies.company_id`, `companies.name`, `companies.contact_name`, `companies.email`, `companies.phone`, `companies.version`, `companies.created_at`, `workspace_selections.owner_id`, `workspace_selections.company_id`, `workspace_selections.period`, `company_month_summaries.owner_id`, `company_month_summaries.company_id`, `company_month_summaries.period`, `company_month_summaries.transaction_count` and `company_month_summaries.supporting_document_count`. Apply generated schema-only migrations to fresh local D1. Verify representative valid, duplicate-key, cross-owner foreign-key, invalid-period and invalid-count inserts.
- [X] T004 [P] Implement the designated-account check and its page/API adapters in `web/src/server/access/accountant.ts` using `web/app/chatgpt-auth.ts`. Follow research and API. Unit-test the allowed ID, missing configuration, wrong ID, and signed-out paths, including same-origin sign-in return and no data calls for denied requests.
- [X] T005 [P] Implement the authorized JSON handler wrapper in `web/src/server/workspace.ts` and browser transport in `web/src/ui/workspace/client.ts` against API. Inject the store operation per handler. Verify all four URLs, body shapes, private cache headers, same-origin write checks, 400/415 parsing errors, typed 401/403/404/409/422/503 responses, and verified display name using fake operations and fetch.
- [X] T006 [P] Implement bootstrap and snapshot reading in `web/src/server/store/read.ts` per model and API. Export a scoped snapshot query reusable inside mutation batches and a read operation for first access. Verify three ordered seeds, concurrent first access, repair of unavailable company or invalid period, repeated reads preserving edits, and zero counts for absent summaries in local D1.

## Phase 3 — US1 Enter a company workspace (P1)

**Independent check.** Open a fresh private workspace as the accountant. Verify Seng Hin, November 2026, both zero counts, three searchable companies, and Manage companies opening the active contact panel.

- [X] T007 [P] [US1] Implement the sidebar and picker in `web/src/ui/workspace/Sidebar.tsx` using UI, design-reference and injected snapshot/select props. Verify the synthetic label, identity and role, current page, name/initials, checkmark and accessible selected state, partial case-insensitive search, empty results, Manage companies, keyboard selection and Escape focus restoration.
- [X] T008 [P] [US1] Implement the shared provider in `web/src/ui/workspace/WorkspaceProvider.tsx` using API and UI. Expose snapshot and actions, serialize mutations, discard superseded reads, refresh on navigation/refocus, and handle denied access and uncertain writes. With deferred fake responses verify confirmed selection and counts change together, failures retain the last good snapshot, and late reads cannot overwrite a save.
- [X] T009 [P] [US1] Build the review landing in `web/src/ui/workspace/ReviewLanding.tsx` and expandable directory in `web/src/ui/setup/CompanyDirectory.tsx` per UI. Accept snapshot and optional add, editor and switch controls via props so later agents can compose them. Verify English period, both counts, matching contact per panel and active panel expanded, including same-name profiles.
- [X] T010 [P] [US1] Connect GET in `web/app/api/workspace/route.ts` and the server snapshot loader in `web/src/server/load-workspace.ts` to the guard and D1 read via API. Test GET and the page loader against an injected identity/store for sign-in, denial before bootstrap and a valid uncached snapshot.
- [X] T011 [US1] Compose the root redirect in `web/app/page.tsx`, dynamic protected `web/app/(workspace)/layout.tsx`, and pages at `web/app/(workspace)/month-end-review/page.tsx` and `web/app/(workspace)/company-setup/page.tsx`. Follow UI and quickstart. Wire the provider, sidebar, review and directory. Verify both direct routes guard data before rendering and the US1 independent check works on local preview.

## Phase 4 — US2 Add and update a company profile (P1)

**Independent check.** Add a synthetic company with blank optional fields, edit all four fields and reopen from a second browser. Cancel, invalid input and a failed save must preserve confirmed data and allow correction.

- [X] T012 [P] [US2] Implement atomic create-and-activate and versioned edit in `web/src/server/store/profiles.ts` per model and API. Unit-test local D1 rollback, retry with the same create ID after a later switch, concurrent duplicate submissions, stale edits, duplicate names, stable IDs and scoped counts after rename.
- [X] T013 [P] [US2] Build the add dialog and active-company editor in `web/src/ui/setup/ProfileForms.tsx` per UI and API. Inject actions, retain dirty drafts on refresh, and reuse a creation ID on retry. Verify keyboard cancel/focus, field errors, workspace copy, conflict reload, optional blank fields, and confirmation only after a successful save using component units.
- [X] T014 [US2] Implement profile validation and mutation routes in `web/src/server/profile-input.ts`, `web/app/api/companies/route.ts` and `web/app/api/companies/[id]/route.ts`. Follow API request/error examples and model transitions. Test trimming, length boundaries, optional blanks, email syntax, ID/version checks, 201 vs replay 200, 404, 409 and authorization before writes.
- [X] T015 [US2] Compose forms and directory in `web/app/(workspace)/company-setup/page.tsx` per UI, preserving its switch control when present. Verify add selects and expands the new entry on this route, a rename updates the picker, and the review landing shows the new company's empty month. Use the US2 quickstart cases for persistence and retry.

## Phase 5 — US3 Switch and resume a company-month (P1)

**Independent check.** Seed two companies across two periods. Switch from both entry points, navigate, and reopen as the same accountant. Confirm the four distinct count pairs survive a rename, the current period is preserved, and other accounts cannot retrieve a snapshot.

- [X] T016 [P] [US3] Implement the owner-scoped switch operation in `web/src/server/store/select.ts` per model and API. Verify selection-only updates, unknown and out-of-owner IDs, atomic snapshot consistency and fresh-session restoration using the local D1 matrix in quickstart. Check the active contact and optional email follow the selected company.
- [X] T017 [US3] Wire selection PATCH in `web/app/api/workspace/selection/route.ts` per API. Verify the browser supplies only companyId, unknown targets return 404, unauthorized calls perform zero writes, and success returns the persisted period and scoped counts.
- [X] T018 [US3] Connect the directory switch control in `web/src/ui/setup/CompanyDirectory.tsx` through the shared provider using a connected component exported alongside the presentational directory. Mount it in `web/app/(workspace)/company-setup/page.tsx` alongside the profile forms. Verify the sidebar and directory both switch via the same action, keep the current route and period, and preserve prior confirmed state on failure. Run the two-browser and keyboard checks in quickstart.

## Phase 6 — Release verification

- [ ] T019 Validate the integrated feature with `web/package.json` scripts and record dated, anonymized results against SC-001–004 in `specs/001-initial-setup/quickstart.md`. Run the complete unit suite, Worker build, local matrix, keyboard walkthrough, hosted Kino login, logout and protected-route checks and five timed accountant walkthroughs. Record actual counts, timings, environment and outstanding checks if access or participants are unavailable. Close the task when the acceptance thresholds are demonstrated. Verify the release exposes only the planned authenticated pages and data routes. Upload and review-specific checks belong to feature 002.

## Dependency graph and parallel dispatch

Each row lists all additional prerequisites beyond earlier dependencies inherited through those IDs. Phases 1 and 2 establish the common baseline. Dispatch any ready story work immediately afterward.

| Task | Required integrated tasks |
|---|---|
| T001 | None |
| T002, T003, T004 | T001 |
| T005 | T002, T004 |
| T006 | T002, T003 |
| T007, T008, T009, T010, T012, T013, T016 | T005, T006 |
| T011 | T007, T008, T009, T010 |
| T014 | T012 |
| T015 | T011, T013, T014 |
| T017 | T016 |
| T018 | T015, T017 |
| T019 | T018 |

**US1 parallel example.** Assign the picker, provider, read-only views and GET route to separate agents (T007–T010). All four can verify against the shared types and fixtures. T011 brings their approved commits together.

**US2 parallel example.** Assign D1 writes and forms together (T012, T013). Dispatch T014 once D1 writes land, even if the form is still in review. T015 owns the next edit of the setup page.

**US3 parallel example.** Start T016 alongside the US1 views and US2 profile work. T017 can land before either UI integration. T018 follows T015 because both edit the setup page. A demo requiring live company switching should include T017 as well as the US1 increment.

## Delivery strategy

Demo US1 first on the seeded workspace. Integrate US2 to demonstrate cross-browser profile maintenance, then US3 to verify isolation and restoration. This is the demo order. The dependency table permits storage, HTTP and UI agents to work on later stories while earlier stories are being integrated. Run T019 against the combined feature before claiming release acceptance.

## Amendment — Public Kino login

The owner approved option A. T004, T010, T011 and their initial verification above record the previous release. The following tasks replace its sign-in behavior. All depend on the [login contract](contracts/login.md). T020 and T021 can proceed concurrently; T022 integrates both. Each task has its own lighter-model implementer, independent higher-capability reviewer and reviewed commit.

- [X] T020 [P] [US1] Implement credentials, rate limiting, revocable sessions, additive D1 migration and unit checks in `web/src/server/session.ts`, `web/db/schema.ts`, `web/drizzle/` and `web/cloudflare-env.d.ts`. Verify expiry, rotation and preservation of prior owner keys.
- [X] T021 [P] [US1] Implement the login page and same-origin form handlers under `web/app/login/` and `web/app/api/auth/`; integrate logout and session-expiry navigation in `web/src/ui/workspace/`. Test redirects, cookie flags, failures and logout.
- [X] T022 [US1] Replace the Sites identity guard in `web/src/server/access/accountant.ts`, wire page/API consumers and update affected tests. Verify protected data stays inaccessible without Kino credentials, provision secrets, deploy and verify publicly reachable login and authenticated workspace access.
