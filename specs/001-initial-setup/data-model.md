# Initial Setup data model

D1 binding `DB` owns durable workspace state. All repository calls require the stable workspace owner key from the verified Kino session. IDs are opaque strings. Preserve company IDs on rename. Never accept an owner ID from a browser.

| Table | Fields and constraints |
|---|---|
| companies | owner_id, company_id, name, contact_name, email and phone (nullable), version (positive integer starting at 1), created_at (UTC). Composite primary key (owner_id, company_id). Names may repeat. |
| workspace_selections | owner_id primary key, company_id, period. Composite foreign key (owner_id, company_id) to companies. One current selection per accountant across devices. |
| company_month_summaries | owner_id, company_id, period, transaction_count and supporting_document_count (nonnegative integers). Composite primary key (owner_id, company_id, period). Composite company foreign key. An absent row reads as zero for both counts. |

Use calendar periods formatted YYYY-MM with a four-digit year and month 01–12. Compare and join on the complete key. A summary is a projection. When review introduces underlying transactions and document records it must update the counts in the same D1 transaction as the change to the counted records, or replace the projection with scoped aggregate queries preserving the read contract. Review-owned file metadata links to private R2 objects. Scope authorization by owner, company and period before streaming any object. Request drafts read the current company's primary contact using its stable ID.

## Bootstrap and transitions

| Seed ID | Company | Primary contact |
|---|---|---|
| primary | Seng Hin Trading Sdn Bhd | Mr Tan |
| meranti | Meranti Services Sdn Bhd | Ms Lim |
| bayu | Bayu Retail Sdn Bhd | Ms Lee |

Seed email and phone as NULL. On first authorized open, insert missing seeds and default selection (primary, 2026-11) atomically. On repeat, preserve edits, current period and added profiles. If an older selection points to an unavailable company, repair to primary with its own counts, preserving a valid period. Repair invalid periods to 2026-11. Use the listed seed order then creation order with ID tie-break for new companies.

- **Add.** Trim all four fields. Require company and contact names. Treat blank email and phone as NULL. Apply the field rules in the API contract. Atomically insert a company and set it active while preserving the stored period. The client's creation ID identifies one logical add across retries. A replay never switches the workspace back.
- **Edit.** Update by owner, company ID and expected version. Only a successful update increments version. A stale version produces a conflict. Renames leave scoped monthly records intact.
- **Switch.** Check ownership, update only the selected company, and read the corresponding period summary. The later committed deliberate switch wins. Future period selection updates only the period for the intended active company.
- **Read.** Return selection, selected company and counts from a consistent snapshot (one query or D1 batch). Loading an empty period does not create review data. Do not expose a previous company's counts while the new snapshot loads.
- **Failure.** Roll back related writes as a unit. Keep drafts in React state for correction or retry. Persist neither drafts nor authenticated responses in browser storage.
