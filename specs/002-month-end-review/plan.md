# Implementation plan · Month-End Review

**Feature** `002-month-end-review` · **Git branch** `main` · **Date** 2026-12-05 · [Specification](spec.md)

## Summary

Extend the accountant's existing Month-end review page from a company summary into a working CIMB review. An accountant can upload and reconcile a statement, inspect supporting evidence, settle exceptions, prepare an editable client email, sign off and export the month. Keep the accounting decisions reproducible in application code. Use OpenAI to read synthetic proof and suggest grounded questions. [PRD](../../Kino-PRD.pdf) · [Design](../../design-reference/index.html)

## Technical context

| Area | Decision |
| --- | --- |
| Application | One existing web app. React 19.2.6, TypeScript 5.9, Next.js 16.3.4 App Router, Vinext 1.0.0-beta.5 Worker build. Use Node 22.13+ for local tools. [Dependencies](../../web/package.json) |
| Authorization | Existing public Kino login and fixed-account server session. Derive the stable workspace owner from the session. Authorize every company-month, original and operation. |
| Data | Drizzle and D1 for all records, leases and durable decisions. Enable the Sites R2 binding BUCKET alongside DB for versioned original bytes. Document migrations before the first writer deploys. |
| Intake | Support one monthly CIMB CSV or selectable-text PDF in RM and up to 60 current PDF/JPEG/PNG supporting files. Reconcile in integer sen. Prototype browser parsing informs the layout adapter. Verify text extraction against the deployed Worker runtime. |
| AI | Server-side Responses with Structured Outputs for proof and draft suggestions. Validate outputs. Retry extraction from the existing R2 version. Matching, eligibility, warnings, send and sign-off stay under application and accountant control. |
| Performance and accuracy | Time about 40 lines and 50 proofs from upload to populated review in under five minutes. Verify all statement rows, ≥90% document types and assignments, zero false matches for absent proof and the four planted warnings. Use separate labelled and demo fixtures. |
| Verification | Direct browser, API or data observation per task. Promptfoo against the synthetic answer key for model-affecting changes. Capture actual outcomes for all six feature criteria using the [quickstart](quickstart.md). |
| Scope | One page with upload, review and request drawers. Preserve Company setup and its selection API. Documents, standalone Client request, actual email delivery and real-record privacy workflows have separate scope. |

## Constitution check

| Gate | Before research | After design |
| --- | --- | --- |
| I. Specified behavior | Four stories and FR-001–026 define the work. | API, review rules and quickstart cover the requirements including failed checks, resolved questions and sign-off races. |
| II. Focused changes | Build on the existing workspace shell and bindings. | Introduce R2 for originals, PDF text extraction for CIMB and D1 leases for resumability. One page owns the workflow. |
| III. Verification | Use hackathon focused checks. | Each workstream has an observable check. Model changes also require labelled Promptfoo results. Unit and end-to-end suites are optional only on explicit request. |
| IV. Compatibility | Existing session, owner IDs, profiles and company selection are inputs. | Additive tables, scoped period selection and an atomic update to the existing summary preserve Initial Setup. |
| V. Data and credentials | Synthetic files only, backend secrets and authenticated reads. | Private R2 originals, explicit scope guards, synthetic-only upload guidance and safe draft validation apply throughout. |
| Delivery | Separate implementer and reviewer per task, one approved task per commit. | File ownership and dependencies below support parallel work with serialized integration and deployments. |

Both design gates pass under [constitution v5.0.0](../../.specify/memory/constitution.md). Runtime acceptance is measured during implementation.

## Project structure

| Location | Owner and purpose |
| --- | --- |
| [research.md](research.md) | Runtime choices, alternatives and failure recovery |
| [data-model.md](data-model.md) | D1 records, keys, concurrency, R2 lifecycle and immutable sign-off |
| [contracts/review-api.md](contracts/review-api.md) | Request, result, scope, concurrency and error contract |
| [contracts/review-rules.md](contracts/review-rules.md) | Shared validation, allocation, category, warning and fixture rules |
| [quickstart.md](quickstart.md) | Local and hosted verification, acceptance evidence and deployment handoff |
| `web/db/schema.ts`, `web/drizzle/`, `web/.openai/hosting.json` | Foundation owner adds the schema, migration and binding. Preserve login/session migrations. |
| `web/src/review/`, `web/src/server/review/` | Proposed shared types and validators, plus separate server modules for intake, reading, matching, requests, closure and sample loading. |
| `web/app/api/reviews/` | Add route handlers by resource. Delegate to server modules using the existing accountant guard. |
| `web/app/(workspace)/month-end-review/`, `web/src/ui/review/` | Keep the existing route. A page integration owner composes isolated React views within the existing workspace provider. |
| `web/examples/month-end-review/`, `web/evals/month-end-review/` | Proposed synthetic fixture manifest and private evaluation runner inputs. Publish demo originals via the authorized file route. |

## Delivery order and independent ownership

These workstreams guide task generation. Each implementation task must name its owned files, prerequisites, contract, acceptance criterion and focused check.

1. **Foundations first.** Publish shared DTOs and error codes from the API contract, the synthetic fixture manifest shape, additive D1 schema and the R2 binding. Serialize schema, lockfile and manifest edits through one owner. Verify the existing setup flow and that the deployed Worker can access both bindings.
2. **Parallel domain work.** Give statement import, proof intake/extraction, deterministic matching, request formatting and the synthetic sample separate modules. They can build against the frozen types and labelled fixtures. Verify respectively with a reconciled statement, a retry on the same file, planted exceptions, a resolved question excluded from email and exact November counts. A single intake coordinator owns reservations and file publication.
3. **Parallel views.** Assign upload/progress, summary/table, line review, and client request to disjoint component files. Each consumes the same scoped read model. Preserve the design's green workspace, four actionable tiles and right-side request drawer. Check keyboard operation, reduced motion, accessible status text and focus restoration at each component's normal entry point. The table defaults to Needs attention and Review is its only row action.
4. **Integrate by vertical slice.** The integration owner sequences changes to the shared page and routes. Advance the selected month's persisted jobs, invalidate stale snapshots on selection changes and update the existing workspace summary. Deliver read-only-safe slices before enabling their write controls. Integrate sign-off after every write path honors its lock. Verify filtered CSV export against the complete month and an authorized second-browser download.
5. **Accept and deploy.** The orchestrator assigns a lighter-model implementer and separate higher-capability reviewer to every task. Use disjoint files or worktrees. On approval integrate one task-ID commit, build and deploy each app-changing commit to the existing Kino Site, verify deployment and record the observed check. Serialize deployment in commit order. Documentation-only changes use a documentation check.

The preprocessed fixture follows the PRD's supplier invoice for Soon Lee on 17 November. The raw ZIP contains a voucher for that case and keeps its own expected labels. The plan requires both the deterministic demo and an independently measured fresh import. [Fixture decision](contracts/review-rules.md#november-acceptance-oracle)
