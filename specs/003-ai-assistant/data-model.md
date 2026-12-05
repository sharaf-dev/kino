# Assistant workspace data

The workspace snapshot exposes `messages` for the current evidence and `earlierMessages` for its read-only transcript from previous revisions, oldest first. Earlier entries preserve the message ID, role, mode, text and original privacy preview. Only current entries expose clickable transaction or document references. Existing workspaces start with an empty earlier transcript.

- **Company** has a stable id, display name and synthetic contact profile.
- **Selection** belongs to the designated accountant and identifies a company, calendar period and opaque selection token. Switching replaces the token even when later returning to the same workspace.
- **Workspace** is unique per accountant, company and period. Its evidence revision changes on imports and review decisions. Its version changes on persisted state edits. The public snapshot contains checked rows, document metadata, user request items, proposal edits, chat messages, and activity. Keep references scoped to this workspace.
- Workspace state is saved in UTF-8 chunks under one generation. The conditional D1 batch publishes a complete generation and retires the previous one. Records created by the initial schema are read from their original row and converted on the next edit.
- **Document** has an opaque id and recorded type, date, party, amount, confidence, and optional original-file id. Store file bytes in R2. Serve an original only after authorizing its corresponding record.
- **Request item** is keyed by bank row id. Preserve edited text and removals while adding new questions. Approved requests and signed months are locked.
- **Run** is keyed by scope, revision and request id. A completed review replays idempotently. Concurrent or stale results cannot change another selection or revision. A failed run may be retried. Record verified references and the actual masked model inputs required for privacy preview.
