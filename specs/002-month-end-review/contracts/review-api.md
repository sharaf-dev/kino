# Accountant review interface

All review routes live under `/api/reviews/{companyId}/{period}`. In the table, paths are relative to that root. Accept a real YYYY-MM. Resolve the owner from the Kino session and verify the company belongs to it before any D1 or R2 access. Use the existing page and API accountant guards. Scope all operations to the explicit path even if another tab changes selection. Send private, no-store responses. Check same-origin on authenticated mutations. [Session guard](../../../web/src/server/access/accountant.ts)

A separate `PUT /api/reviews/selection` accepts `{"companyId":"primary","period":"2026-11"}` and returns the existing workspace snapshot. Update period only if that company is still selected, else return 409. Leave the existing company selection endpoint and its clients compatible. Cancel stale loads when selectors change.

## Requests and results

| Method and path | Input | Success |
| --- | --- | --- |
| GET / | None | 200 snapshot with company, period, revision, statement source/balances, summary, rows, current file list with previous version IDs, check progress, draft availability, sign-off time and allowed actions. Empty month returns zeros and an empty list. |
| GET /statement-template | None | 200 downloadable UTF-8 CSV with the six import headings in FR-003. |
| POST /batches | batchId, items [{itemId,kind,filename,replaceSlotId?}]. | 201 receipt reserving all required slots atomically or 409 if the batch would exceed 60. Replay the batch ID after an interrupted response. Publish each item independently. |
| POST /uploads | Multipart fields kind (statement/proof), batchId, itemId, file, optional replaceSlotId. Each file has a stable Idempotency-Key. Include expected current file version for a replacement. | 201 durable proof receipt, or 202 staged statement with operationId for validation. A ready replacement statement requires explicit confirmation. Existing proof replacement uses its slot. |
| GET /operations/{id} | None | 200 scoped operation, stage, safe error and next action. Invalid statements identify row and field when available. |
| POST /operations/{id}/confirm or /cancel | expectedRevision | 200 applied/cancelled. First valid statement can publish without replacement confirmation. Revalidate target generation on confirm. |
| POST /checks/advance | No input | 200 progress including pending, completed, failed, current filenames and totals. Claim bounded work and return 202 while advancing asynchronously. UI repeats during processing and on reopen. |
| POST /files/{versionId}/retry | None | 202 extract job for current stored proof or prior receipt. |
| GET /files/{versionId}/original | None | 200 authorized attachment with safe filename and detected content type, including superseded versions. |
| GET /lines/{lineId} | None | 200 row, warnings, current linked/candidate proof, available amounts, notes, fallback choices, decision basis and category choices. |
| PUT /lines/{lineId}/links | expectedRevision, mode auto/manual, allocations [{fileVersionId,amountSen}] | 200 revision and updated line. Manual list replaces its prior links, empty list unlinks. Auto clears manual control and recomputes. |
| PATCH /lines/{lineId} | expectedRevision, category and/or note, optional decision (resolve/dismiss/assume) | 200 revision and updated line. Apply FR-015 validation. Saving a category or note alone does not imply resolution. |
| GET /draft | None | 200 versioned draft or empty draft, with current question state for each line. |
| POST /draft/suggest | Open line IDs to add | 200 proposed items (unpersisted). Group by review category. Ground generated text in server-provided facts. Provide editable, grounded template suggestions if generation is unavailable. |
| PUT /draft | expectedRevision, ordered items [{lineId,question}] | 200 saved draft, revision and Not sent. Reject duplicated, unknown, newly added closed lines, unrelated URLs and whitespace-only text. Previously saved resolved items may remain. |
| POST /draft/email-preview | Current edited items as above | 200 to, subject, body and outstanding count. Validate text, re-read current rows and exclude resolved items. This read-only preparation neither saves edits nor records a send. UI opens encoded mailto on user action. |
| POST /sample | expectedRevision, replaceConfirmed boolean | 200 scoped sample snapshot after publication or 202 operation receipt while staging. Only primary/2026-11. Occupied month requires confirmation against the displayed revision. |
| POST /clean | expectedRevision, confirmed true, Idempotency-Key header | 200 revision after clearing the unsigned company-month and its stored originals. Retry the same request after an interrupted cleanup. |
| POST /sign-off | expectedRevision, confirmed true | 200 signedAt, revision after atomic eligibility check. |
| GET /export.csv | None | 200 attachment for every active bank line in original order. Use the eleven FR-021 columns, decimal RM, quote embedded quotes, delimiters and newlines, neutralize spreadsheet formulas in untrusted text. |

Responses with a changed revision invalidate the client's snapshot. Re-fetch before rendering totals or enabling sign-off. Uploads for distinct slots use operation/slot guards so progress on another file does not invalidate a whole batch. Use an Idempotency-Key on state-changing commands with side effects. Repeat same key/body returns its result, and reuse with different input returns 409. A refresh may safely replay the operation-receipt lookup.

Example proof receipt after transfer, before extraction:

```json
{"operationId":"op-17","fileVersionId":"proof-v2","slotId":"slot-4","storage":"available","check":"queued","revision":18}
```

Example summary in a populated snapshot:

```json
{"total":38,"clear":33,"needsAttention":5,"percentComplete":87,"matched":33,"missingProof":3,"flagged":2,"assumed":1}
```

A line includes ID, date, description, reference, signed amount in sen, category, proof state, open review category or null, warning codes and human-readable reasons. Present distinct states for storage, processing, evidence and accountant decisions. Sign-off availability comes from the server.

## Error and handoff behavior

Errors use `{"error":{"code":"CHECKS_PENDING","message":"Finish the remaining proof checks before signing off."}}`. Preserve the existing authentication envelope for 401 SIGN_IN_REQUIRED. Use 400 for malformed payload, 404 for missing or out-of-scope records, 415 for unsupported formats, 422 for invalid rows, allocations, notes or draft fields, and 409 for stale revision, confirmation required, slot limit, locked month, open lines or unfinished checks. Return 503 for temporary storage or service unavailability with a retry action. A persisted proof whose extraction fails stays in the snapshot with Check failed. An unreadable original completed by the reader stays Needs attention. Client shows per-item results and retries only failed transfers.

The email preview renders a fixed subject with company and month, immutable date/amount/party for each question, and the footer “We will never ask for passwords, OTPs, bank logins or payments.” Compare any URL with the approved company upload address on the server. When none exists, refer to the usual upload page without a URL. Use saved contact email or leave To empty. If no open questions remain, return an empty outstanding list and disable Send via email. WhatsApp stays disabled.

## Reader and matcher handoff

The reader consumes a scoped file version and returns one of three outcomes. A successful reading includes the document type, readability, and fields shown below. Use a strict Structured Outputs object schema with required keys and no additional properties. Dates are ISO calendar dates, monetary values are integer sen and missing values use null. Confidence is a number from 0 to 1 for each field. The following is a synthetic example.

```json
{
  "type":"supplier_invoice","readability":"readable",
  "date":{"value":"2026-11-16","confidence":0.99},
  "totalSen":{"value":118000,"confidence":0.99},
  "party":{"value":"Soon Lee Industrial","confidence":0.96},
  "documentNumber":{"value":"SYN-119","confidence":0.98},
  "approvalSignature":{"value":null,"confidence":0.0}
}
```

Use snake_case for the eight document-type labels in the rules contract. For vouchers, the signature value is true, false or unknown (null). For unreadable or blank evidence, return readability unreadable with unknown fields, preserve the original and show Needs attention. Provider outage, refusal, truncation or invalid structured output yields a retryable failure without verified fields. Record prompt, model and schema versions server-side. During implementation, select the low-confidence cutoff against the labelled synthetic evaluation and version it with the extractor. The matcher consumes validated fields with an explicit usable-for-matching flag, the current source versions and manual allocations. Its result contains allocations, candidate links, per-line proof states and reasons, warning codes and decision-basis fingerprints. Publish the result only for the revision evaluated.
