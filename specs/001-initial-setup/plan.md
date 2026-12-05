# Implementation plan for Initial Setup

**Feature** `001-initial-setup` · **Git branch** `main` · **Date** 2026-12-05 · [Feature specification](spec.md)

## Summary

Deliver Company setup and a minimal Month-end review landing in one private accountant workspace. The first authorized visit opens Seng Hin Trading for November 2026 with zero transactions and supporting documents. The accountant can maintain profiles and switch companies from either page. D1 restores the confirmed company and period on a second device. Feature 002 extends the landing route with month selection and review workflows.

## Technical context

| Area | Decision |
|---|---|
| Runtime | TypeScript, React frontend and Next.js App Router handlers on a Sites Vinext Cloudflare Worker. Use the starter's supported, lockfile-pinned dependency set and Node 22.13+ toolchain. |
| Access | Public login with one operator-provisioned username and salted password verifier. The Worker validates an expiring, revocable D1 session before protected reads and writes. See the [login contract](contracts/login.md). Dynamic protected pages, uncached private API responses. |
| Storage | D1 binding DB for all application records. Drizzle schema and migrations. R2 binding stays null in setup because this feature has no uploads. The first upload feature owns private R2 objects and D1 file metadata. |
| Validation | For each hackathon task, exercise its changed behavior directly. Skip unit and end-to-end suites unless explicitly requested. Use the quickstart for applicable scenarios. |
| Scale and outcome | One accountant, three initial companies, one login screen and two workspace screens. Meet the spec's four-of-five unassisted two-minute walkthrough target. |
| Design inputs | Reference sidebar, picker and expandable company forms. Use the reference's seed values. The hosted database supersedes prototype browser storage. |

## Constitution check

| Gate | Before research | After design |
|---|---|---|
| I. Specified behavior | All work traces to FR-001–014 and SC-001–004. | Shared types, page interactions and acceptance matrix cover those IDs. |
| II. Focused changes | Deliver only workspace, setup and review landing. | Review controls, uploads and AI belong to later features. |
| III. Verification | Focused, observable acceptance checks. | Quickstart covers denials, rollback, retry, validation, keyboard use and cross-device checks. |
| IV. Compatibility | Stable company IDs and a shared company-period scope. | Rename preserves monthly records. Versioned migrations, profile conflict handling and the landing contract protect consumers. |
| V. Safe data, stack and storage | Synthetic profiles, one authorized account, D1 persistence. | Protected handlers enforce owner scope. Private R2 integration contract is defined for future uploads. No model calls or model evaluations apply to setup. |
| Development workflow | Establish shared contracts before task assignment. | Work boundaries below identify prerequisites and ownership. Independent work receives separate implementation, review and commit. |

Both design gates pass against constitution v5.0.0. Runtime and usability verification take place during implementation.

## Project structure

Planning artifacts are [research](research.md), [data model](data-model.md), [API and repository contract](contracts/workspace.md), [UI contract](contracts/interface.md) and [validation guide](quickstart.md).

Use a single Sites project under `web/`. Keep the existing design reference as input. Planned source ownership:

| Location under web/ | Responsibility |
|---|---|
| package manifests, starter configuration, Worker entry, app/layout.tsx, src/workspace/contract.ts | Build and test foundation, shared DTOs, port signatures and typed outcomes |
| db/, drizzle/, src/server/store/ | Schema, migration, bootstrap, persistence and counts |
| src/server/access/, src/server/session.ts, app/login/, app/api/auth/ | Trusted identity, protected page and API guards |
| app/api/, src/server/workspace.ts | HTTP handlers, authorization wiring, validation, mapped errors and snapshot assembly |
| src/ui/workspace/ | Browser adapter, shared provider, sidebar and picker |
| src/ui/setup/ | Expandable directory, add dialog, edit forms and feedback |
| app/page.tsx, app/(workspace)/ | Protected layout, root redirect, setup and review landing routes |
| Colocated unit tests | Each component, route, access or store owner covers its own behavior |

## Implementation sequencing

1. Freeze the two contracts, then establish the Sites scaffold, package/test configuration, shared types and injectable ports. Verify a Worker build before assigning downstream integration.
2. The orchestrator can assign the D1 store, access guard, sidebar/provider and setup form to independent implementers using the contracts and disjoint directories. UI teams use synthetic snapshots and injected actions. Storage and guard teams own their respective unit fixtures.
3. Wire handlers after the storage and guard ports are available. Compose protected layouts and pages after the UI and access modules are ready. Keep shared config changes with the foundation owner. Validate account checks before bootstrap and scope counts to the selected company and period.
4. For every implementation task, assign a lighter-model implementer and a separate higher-capability reviewer. The reviewer checks acceptance criteria, contract compatibility and the focused verification result. Resolve findings, commit each approved task individually, and build and deploy application changes immediately. Confirm each deployment succeeds. The task breakdown should cite the relevant artifact, owned paths, prerequisites and verification for each assignment.

For the login cutover, apply the additive migration and configure the existing workspace owner key. Verify login, direct route denial, expiry and logout while hosting is private. Publish the same tested build to a public audience and repeat anonymous, authenticated and post-logout checks. The previous Site version and private audience are the rollback target.
