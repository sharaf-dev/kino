# Kino Constitution

## Core Principles

### I. Specified Behavior

Each feature MUST have a specification that describes its intended behavior and
testable acceptance criteria. Changes to agreed behavior MUST be reflected in the
specification before implementation is accepted.

### II. Focused Changes

Changes MUST stay within their stated scope. New dependencies or abstractions MUST
address a requirement or remove duplication that would otherwise make the change
harder to verify or maintain. The change description MUST record that reason.

### III. Verification

During the hackathon, verify each implementation task with the quickest direct
check that demonstrates its acceptance criterion. A browser interaction, API
request, or focused data check is sufficient. Record the action and observed
result. Skip writing and running unit tests and end-to-end suites unless the
maintainer explicitly requests them for that task.

### IV. Compatibility

Changes MUST preserve documented behavior for existing callers and existing data
unless the specification explicitly approves a breaking change. A breaking
change MUST document who is affected, what changes, and how to migrate.

### V. Safe Handling of Data and Credentials

Credentials and private data MUST stay out of version control, logs, and test
fixtures. Tests that need representative data MUST use synthetic or appropriately
redacted fixtures.

The MVP MUST use only synthetic company records, statements, and supporting
documents. Synthetic MVP inputs may be sent to AI models without masking.
Any future feature that processes real records MUST mask personal names and all
but the last four digits of bank account numbers before sending text, document
pages, or images to an AI model. OpenAI API calls MUST run on the backend, with
API keys stored as server-side secrets.

## Project Constraints

Changes MUST follow repository conventions where those conventions are documented
or established in existing code. A change that intentionally replaces a convention
MUST explain its reason and update the affected project guidance.

### Application Stack

- The frontend MUST use React. The backend MUST use Next.js App Router route
  handlers.
- Kino MUST target ChatGPT Sites for hosting. Its server build MUST produce the
  Cloudflare Worker entry point required by Sites. Use a compatible build path
  such as the Sites Vinext integration and verify the Next.js features each
  implementation uses. [Next.js on Cloudflare Workers](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/)
- Cloudflare D1 MUST be the source of truth for all persisted application
  records, including company profiles, user selections, transactions, file
  metadata, matches, exceptions, notes, request drafts, and sign-offs.
  All uploaded files MUST be stored in Cloudflare R2 and linked to their D1
  records. The backend MUST authorize access to both records and files for the
  relevant company and period. Confirm an upload only after the file and its
  record are both available. The accountant MVP MUST expose a public Kino login and authorize protected
  data with a server-validated session for its single fixed account. Preserve
  the existing D1 owner key across the migration from Site identity. [Sites data and connections](https://learn.chatgpt.com/docs/sites/data-and-connections)

### OpenAI Services

- Use the Responses API with Structured Outputs for OCR and field extraction
  from PDFs and images, and for editable client-request drafts grounded in
  recorded exceptions. Kino MUST validate extracted values and route unreadable
  or ambiguous evidence to Needs attention. [File inputs](https://developers.openai.com/api/docs/guides/file-inputs) · [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs)
- The Decisions API MAY classify documents, score readability, and help rank
  ambiguous payee matches. Its results are inputs to the review workflow. Kino
  MUST enforce balance reconciliation, date and amount rules, and proof
  allocation in application code. The accountant MUST resolve exceptions,
  control client messages, and confirm sign-off. [Decisions API](https://developers.openai.com/api/docs/guides/decisions)
- Document processing MAY use Responses API background mode and webhooks when
  it needs to continue after the upload request returns. Use the Batch API for
  offline evaluations or historical backfills. Live review processing MUST meet
  the feature's response-time target. [Background mode](https://developers.openai.com/api/docs/guides/background) · [Webhooks](https://developers.openai.com/api/docs/guides/webhooks) · [Batch API](https://developers.openai.com/api/docs/guides/batch)
- When a review assistant is in scope, function calling MAY give it read-only
  access to authorized transactions and evidence. File Search MAY retrieve
  relevant guidance from approved accounting handbooks and client document
  checklists. [Function calling](https://developers.openai.com/api/docs/guides/function-calling) · [File Search](https://developers.openai.com/api/docs/guides/tools-file-search)

## Development Workflow

Feature plans MUST identify applicable principles and describe how the work will
be verified. Before accepting a change, the reviewer MUST check that the
implementation meets its acceptance criteria, inspect the verification results,
and resolve any unmet constitutional requirement.

Changes to model-assisted extraction, classification, or matching MUST be checked
against a labelled synthetic answer key. Use Promptfoo for repeatable model and
prompt evaluations, with assertions for extracted fields, document types, match
outcomes, and the planted exceptions relevant to the change.
[Promptfoo guide](https://developers.openai.com/api/docs/guides/promptfoo-codex)

### Planning and Task Breakdown

- `$speckit-plan` MUST produce the documentation agents need before dependent
  tasks are assigned. For shared interfaces, define API contracts, relevant
  data schemas, error behavior, and example inputs and outputs in the feature's
  planning artifacts. Each task MUST reference the artifacts it relies on.
- `$speckit-tasks` MUST break features into independently implementable,
  testable tasks. Each task MUST identify its deliverable, acceptance criteria,
  file ownership, prerequisites, and verification steps. Schedule shared
  foundations first and group tasks that can run in parallel once their
  prerequisites are complete and their writes can be kept separate.

### Implementation and Review

- An orchestrator agent MUST manage implementation, assign ready independent
  tasks to multiple sub-agents in parallel when capacity allows, and coordinate
  changes to shared contracts and integration. Parallel implementers MUST have
  separate worktrees or disjoint file ownership. Tasks that change the same
  shared files MUST be sequenced.
- Every implementation task MUST have an implementer sub-agent using a lighter
  model and a separate reviewer sub-agent using a higher-capability model. The
  reviewer MUST check the task's acceptance criteria, shared contracts, and
  the observed result of the focused check. The orchestrator MUST route findings back to the
  implementer and obtain review approval before accepting the task.
- After review approval, the orchestrator MUST integrate each task in its own
  Git commit identified by task ID. For each task that changes the running app,
  build and deploy that commit to the current Kino Site immediately. Serialize
  deployments in integration order and confirm the deployment succeeds before
  marking the task complete. Include the focused check and review outcome in
  the handoff. Documentation-only changes complete after a documentation check.

## Governance

This constitution governs Kino's project specifications, plans, implementations,
and reviews. When project guidance conflicts with the constitution, the
constitution takes precedence.

Amendments MUST document their rationale, identify affected work, and receive
maintainer approval. If an amendment makes existing work noncompliant, it MUST
include a migration plan. Feature plans and change reviews MUST identify
applicable requirements and record how they were met.

Use a MAJOR version for incompatible removals or redefinitions of governance or
principles, a MINOR version for additions or material expansions, and a PATCH
version for wording corrections and clarifications that preserve meaning. Record
the amendment date when the constitution changes and retain the original
ratification date.

**Version**: 5.0.0 | **Ratified**: TODO(RATIFICATION_DATE) | **Last Amended**: 2026-12-05
