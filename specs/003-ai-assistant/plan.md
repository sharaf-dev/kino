# Hosted assistant implementation plan

The feature adds the accountant’s assistant to the React workspace and exposes Next.js App Router handlers through the Sites Worker. Initial Setup and Month-End Review supply the access rules, sample, and checker. This branch supplies the minimum workspace, import, evidence-detail and request-editor surfaces needed to exercise the assistant through a normal application entry point.

## Delivery

1. Wire the Sites build, local deployment bindings, authenticated page and route wrappers.
2. Persist the selected workspace and recorded review state in D1. Store confirmed originals in R2. Reuse the reference checker and reconcile the November invoice fixture.
3. Run the approved chat behavior against those authoritative records. Validate model citations and propagate retryable provider failures.
4. Connect the floating launcher, imports, evidence details and existing request workflow in React. Verify the complete flow through a browser.

## Constitution checks

Use a server-side designation check on every record, file and chat route. Use a consistent workspace version for writes, and an evidence revision for assistant runs. Original files, credentials and raw private chat stay out of model evidence and logs. Use synthetic records in tests. Preserve human approval, communication and sign-off. Verify the Worker build and the contract with local D1/R2 before updating the pull request. Each implementation task has its own reviewed commit.

See the [HTTP contract](contracts/api.md), [data model](data-model.md), [runtime decisions](research.md), [tasks](tasks.md), and [verification guide](quickstart.md).
