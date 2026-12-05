# Hosted assistant implementation plan

The current implementation integrates the shared NVIDIA assistant into the authenticated review application under `web/`. The [review integration contract](contracts/review-integration.md) covers its routes, authoritative data and acceptance criteria. The original standalone application described below remains available for compatibility.

The feature adds the accountant’s assistant to the React workspace and exposes Next.js App Router handlers through the Sites Worker. Initial Setup and Month-End Review supply the access rules, sample, and checker. This branch supplies the minimum workspace, import, evidence-detail and request-editor surfaces needed to exercise the assistant through a normal application entry point.

## Delivery

1. Wire the Sites build, local deployment bindings, authenticated page and route wrappers.
2. Persist the selected workspace and recorded review state in D1. Store confirmed originals in R2. Reuse the reference checker and reconcile the November invoice fixture.
3. Run the approved chat behavior against those authoritative records. Validate model citations and propagate retryable provider failures.
4. Connect the floating launcher, imports, evidence details and existing request workflow in React. Verify the complete flow through a browser.

## Constitution checks

Use a server-side designation check on every record, file and chat route. Use a consistent workspace version for writes, and an evidence revision for assistant runs. Original files, credentials and raw private chat stay out of model evidence and logs. Use synthetic records in tests. Preserve human approval, communication and sign-off. Verify the Worker build and the contract with local D1/R2 before updating the pull request. Each implementation task has its own reviewed commit.

See the [HTTP contract](contracts/api.md), [data model](data-model.md), [runtime decisions](research.md), [tasks](tasks.md), and [verification guide](quickstart.md).

## NVIDIA developer endpoint

Use NVIDIA-hosted Inkling 2 Small for the hackathon so Mei can investigate specific transactions and draft client questions within the free developer allocation. The Worker sends masked chat and handles three read-only function calls. Prime automatic reviews with the open-exceptions lookup. Validate the answer against the records returned. Keep failures retryable and manual review available when NVIDIA reaches its free limits.

T05 and T06 can proceed independently against the [provider contract](contracts/api.md). Verify the outbound host, failures, masking, legacy privacy previews, all November exceptions, and edits after reload. Run the compiled Worker browser test with the provider fixture and repeat the import and follow-up with a real NVIDIA developer key.
