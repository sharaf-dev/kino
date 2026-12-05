# Initial Setup research

## Hosting and identity

**Decision.** Host the public login on Sites and validate the fixed accountant credentials in the Worker. Store a salted verifier in hosted secrets and a digest of each expiring session token in D1. The existing owner key continues to scope workspace data after cutover.

**Rationale.** The accountant needs access from a browser without a ChatGPT account. Kino must control both the login and direct record access. The user selected the public login over the prior owner-private deployment. [Login contract](contracts/login.md)

## Cross-device storage and atomic writes

**Decision.** Generate schema-only D1 migrations with the starter's Drizzle tools. Initialize synthetic records after authorization using stable IDs and insert-if-absent semantics. Bind SQL parameters and group dependent writes in D1 batches. Read the primary for immediate visibility across devices. Reserve private R2 for the first upload feature.

**Rationale.** Atomic writes keep selection and profiles consistent when adding a company. Scoped primary reads let another browser immediately reopen confirmed data. A non-sensitive company-month summary supplies landing counts and a narrow integration point for review. [D1 batches](https://developers.cloudflare.com/d1/worker-api/d1-database/) · [D1 read consistency](https://developers.cloudflare.com/d1/best-practices/read-replication/)

**Alternatives considered.** The prototype's localStorage cannot restore work on another device. Independent writes can activate a company whose creation fails. A generic JSON blob for all review records would couple setup to the review schema.

## Interface and validation

**Decision.** Use the reference's search popover, native buttons, expandable profiles and Add company dialog. Give field errors an accessible association with the input. Unit-test behavior with Vitest, React Testing Library and a local D1 binding for persistence units.

**Rationale.** The reference supplies exact seed names, contact labels, initials and keyboard-operable controls. Native controls minimize custom key handling. Repository tests can exercise constraints and transaction rollback against actual SQLite semantics. [Design reference](../../design-reference/index.html) · [Disclosure pattern](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/) · [Cloudflare Workers test recipes](https://developers.cloudflare.com/workers/testing/vitest-integration/recipes/)

**Alternatives considered.** A custom ARIA listbox would need additional focus management. Browser automation adds little to the unit checks and the specified human walkthrough.
