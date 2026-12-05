# Initial Setup research

## Hosting and identity

**Decision.** Adopt the Sites Vinext starter with React, Next.js App Router and the starter's Worker build. Use a private Site and compare the server-provided site-scoped user ID with the operator-configured `ACCOUNTANT_USER_ID` on every protected page and route. Missing configuration denies workspace and API access. The signed-in setup view displays the visitor's own site-scoped ID for the operator to configure. The loopback starter identity is suitable for local development.

**Rationale.** Sites authenticates visitors, but sign-in alone does not determine which accountant owns Kino. Configure the trusted ID out of band. Use the starter's server-only identity helpers behind Sites ingress, dynamic rendering, and private, uncached responses. Email, company contact fields, browser-supplied identity and service credentials cannot establish membership. The starter emits the Worker entry point with its `sites()` build integration. [Sites data and connections](https://learn.chatgpt.com/docs/sites/data-and-connections) · Installed Sites 1.1.7, `references/identity-and-secrets.md` and `templates/vinext-starter/README.md`.

**Alternatives considered.** A custom OAuth flow duplicates Sites sign-in. Assigning the first visitor would let the wrong visitor claim the workspace.

## Cross-device storage and atomic writes

**Decision.** Generate schema-only D1 migrations with the starter's Drizzle tools. Initialize synthetic records after authorization using stable IDs and insert-if-absent semantics. Bind SQL parameters and group dependent writes in D1 batches. Read the primary for immediate visibility across devices. Reserve private R2 for the first upload feature.

**Rationale.** Atomic writes keep selection and profiles consistent when adding a company. Scoped primary reads let another browser immediately reopen confirmed data. A non-sensitive company-month summary supplies landing counts and a narrow integration point for review. [D1 batches](https://developers.cloudflare.com/d1/worker-api/d1-database/) · [D1 read consistency](https://developers.cloudflare.com/d1/best-practices/read-replication/)

**Alternatives considered.** The prototype's localStorage cannot restore work on another device. Independent writes can activate a company whose creation fails. A generic JSON blob for all review records would couple setup to the review schema.

## Interface and validation

**Decision.** Use the reference's search popover, native buttons, expandable profiles and Add company dialog. Give field errors an accessible association with the input. Unit-test behavior with Vitest, React Testing Library and a local D1 binding for persistence units.

**Rationale.** The reference supplies exact seed names, contact labels, initials and keyboard-operable controls. Native controls minimize custom key handling. Repository tests can exercise constraints and transaction rollback against actual SQLite semantics. [Design reference](../../design-reference/index.html) · [Disclosure pattern](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/) · [Cloudflare Workers test recipes](https://developers.cloudflare.com/workers/testing/vitest-integration/recipes/)

**Alternatives considered.** A custom ARIA listbox would need additional focus management. Browser automation adds little to the unit checks and the specified human walkthrough.
