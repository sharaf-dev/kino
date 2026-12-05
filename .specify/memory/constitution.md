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

Changes MUST be verified against their acceptance criteria or stated bug fix.
Unit tests satisfy the automated testing requirement. End-to-end tests are
optional.

Behavioral fixes MUST have regression coverage when existing checks would miss
the failure and an automated test is practical. When verification relies on a
manual check, the change description MUST record the steps and result.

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
pages, or images to an AI model. Inference API calls MUST run on the backend, with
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
  record are both available. When account-based access is in scope, use Sign in
  with ChatGPT. [Sites data and connections](https://learn.chatgpt.com/docs/sites/data-and-connections)

### Model services

- Use the Responses API with Structured Outputs for OCR and field extraction
  from PDFs and images. Kino MUST validate extracted values and route unreadable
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
- The month-end assistant MUST use the selected NVIDIA free developer endpoint for model-backed chat, reviews,
  and drafts. Its tools may read authorized transactions and evidence. Kino
  MUST validate model-selected tools, citations, and editable request items
  against the current workspace. Store the NVIDIA credential on the server.
  [NVIDIA developer endpoint](https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b/build)
- File Search MAY retrieve guidance from approved accounting handbooks and client
  document checklists. [File Search](https://developers.openai.com/api/docs/guides/tools-file-search)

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
  applicable unit-test results. The orchestrator MUST route findings back to the
  implementer and obtain review approval before accepting the task.
- After review approval, the orchestrator MUST integrate each task in its own
  Git commit before marking it complete. The commit message MUST identify the
  task. The orchestrator MUST record the test and review results and keep
  unrelated workspace changes out of the commit.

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

The 4.0 amendment moves assistant inference and client-request drafting to the
maintainer’s chosen free NVIDIA developer endpoint. Existing installations configure
`NVIDIA_API_KEY` and restart the Worker. Saved workspaces and drafts use their
existing D1 schema. The separate document-extraction feature retains its own
service requirements.

**Version**: 4.0.0 | **Ratified**: TODO(RATIFICATION_DATE) | **Last Amended**: 2026-12-05
