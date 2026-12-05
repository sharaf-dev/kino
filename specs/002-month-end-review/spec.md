# Feature Specification: Month-End Review

**Created**: 2026-12-05

**Status**: Draft

**Input**: Build Kino's Month-end review page so an SME accountant can import one CIMB statement, check each transaction against proof, prepare client questions and close the selected month.

[PRD, pp. 2–11 and 18–19](../../Kino-PRD.pdf) · [Month-end review design](../../design-reference/index.html) · [Synthetic sample upload files](../../design-reference/november-sample-files.zip)

## Clarifications

### Session 2026-12-05

- Q: What happens when a proof file is saved but the reading service is temporarily unavailable? → A: Keep the original, show Check failed and offer Retry check on that file.
- Q: What happens to a saved client question once its transaction is resolved? → A: Keep its wording visible in the draft, mark it Already resolved and exclude it from the email.
- Q: When can the accountant sign off if uploaded proof is still being checked? → A: Disable sign-off until all checks finish. Recalculate the open count and enable sign-off only if it is still zero.
- Q: How can the accountant correct a file in the MVP? → A: The accountant can re-upload files from Month-end review, including replacing uploaded proof with a corrected copy.
- Q: Is masking required for the MVP? → A: The MVP uses synthetic data only, and synthetic inputs may be sent to the model without masking.
- Q: What happens if more than one proof match is plausible? → A: The transaction is highlighted in Needs attention for the accountant.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Start a month and upload its records (Priority: P1)

As an accountant, I want to select a company and month and add its statement and supporting files so every check starts from the correct records.

**Why this priority**: Reliable imports establish the transaction list and the evidence available to check it.

**Independent Test**: Open a fresh synthetic company-month and exercise both upload paths with valid and invalid files.

**Acceptance Scenarios**

1. **Given** a fresh company-month, **when** I select its month and year, **then** the page shows that company, period and zero transactions and supporting files. **When** I upload proof first, the document count increases, file-by-file progress is visible and the transaction count stays zero. (FR-001, FR-002, FR-005)
2. **Given** a valid selected-month CIMB CSV or supported text PDF, **when** I upload it, **then** I see progress and obtain every line with an identified source and reconciled balance. **Given** an unsupported PDF, an out-of-month row or a non-reconciling balance, I see a specific error and can retry while existing data stays intact. (FR-003, FR-004, FR-005)
3. **Given** a month with a statement, proof, decisions and a client request, **when** I submit a valid replacement, **then** Kino asks for confirmation. Cancel keeps the current month intact. Confirm replaces the transactions, clears their decisions and requests, retains the proof and checks the replacement. Switching companies or periods keeps the work in its original company-month. (FR-001, FR-006)
4. **Given** a batch with a blank file, an unreadable photo, a readable photo and enough room under the cap, **when** it finishes processing, **then** every file is accounted for, readable content has extracted fields, and files needing replacement are identified in the upload results. An upload exceeding the 60-file cap explains the limit and preserves the current file set. (FR-005, FR-007, FR-008)
5. **Given** an accepted statement and proof batch, **when** I reopen the same company-month in a second authorized browser session, **then** the imported lines and proof metadata are available and the original files can still be retrieved. **Given** a file transfer or record save fails, **when** I retry, **then** Kino reports the failure and confirms only files whose originals and records are available. Retrying leaves one record per successfully uploaded item in the attempted batch. (FR-005, FR-025)
6. **Given** I uploaded unreadable proof to an unsigned month, **when** I re-upload a corrected copy as its replacement, **then** Kino retains the original, processes the new file, and recalculates the affected matches and counts using the new evidence. If saving the replacement fails, the prior document remains current. (FR-026)
7. **Given** I am preparing to upload a statement or proof in the MVP, **when** I open Upload files, **then** the page identifies the workspace as a synthetic demo and asks me to use synthetic files only. (FR-024)

### User Story 2 - Understand completeness and investigate exceptions (Priority: P1)

As an accountant, I want Kino to check each line and show me the exceptions and their reasons so I can spend time on decisions.

**Why this priority**: Finding every open issue without double-counting is the core value of the page.

**Independent Test**: Load the November sample and compare its counts, evidence, flags and filters with the PRD and the sample acceptance example below.

**Acceptance Scenarios**

1. **Given** the Seng Hin Trading November 2026 demo workspace, **when** I choose Try sample month, **then** the pre-processed data loads and the summary, category counts, default queue and All transactions view agree with the November sample acceptance example. If the month already has records, I must confirm before any are replaced. (FR-009, FR-012, FR-013, FR-022)
2. **Given** the paired Soon Lee payments, the RM6,500 voucher, the marketplace payout, the ATM withdrawal and the bank fee, **when** I inspect their rows and open Review, **then** warning reasons, links and evidence status follow the November example. A missing-proof row shows fallback evidence options. (FR-009, FR-010, FR-011, FR-013, FR-014)
3. **Given** open and clear transactions, **when** I select a category or search by description, reference, amount or flag label, **then** the displayed count reflects the results and the Needs attention badge keeps the full queue count. The Clear and Needs attention cards each open the corresponding view. Results can be navigated across pages without omitting or duplicating rows. (FR-012, FR-013)
4. **Given** multiple invoices cover one payment or one invoice is paid in instalments, **when** Kino checks coverage, **then** it can link the correct evidence to each line without allocating more than the document covers. An unpaid balance, ineligible quotation or uncertain evidence cannot produce a full match. (FR-008, FR-009)
5. **Given** proof with a quotation, a brochure, an exact duplicate and a prior-month invoice outside the credit window, **when** Kino checks eligibility, **then** each is retained with its set-aside reason. An otherwise eligible invoice dated 60 days before payment can still match. (FR-008, FR-009)
6. **Given** two plausible sets of proof remain for a bank line after applying the match rules, **when** Kino reviews that line, **then** it stays in Needs attention under Missing proof, with the reason Multiple possible matches. Review shows the candidate evidence so I can choose the correct link. (FR-009, FR-013, FR-014)

### User Story 3 - Prepare a specific client request (Priority: P1)

As an accountant, I want to edit one grouped message from the review queue and open it in my email app so the client knows what evidence or answer to provide.

**Why this priority**: A specific request makes it easier to obtain the remaining evidence and leaves the accountant in control of sending.

**Independent Test**: From a seeded open queue, draft a request, change one item, remove another, save, reopen and open the email composer.

**Acceptance Scenarios**

1. **Given** open rows with missing proof, flags or a payment-purpose question, **when** I choose Draft client request, **then** a right-side drawer shows groups by review category, with one plain-English question per included transaction containing the amount, date, counterparty and what's needed. Each editable item has a remove control beside its transaction label. (FR-016)
2. **Given** an existing draft, **when** I edit or remove items, add an outstanding item and Save draft, **then** the saved message is available in a second authorized browser session and on the Client request page for the same company and period when that page is available. Changes to the draft leave review decisions intact. (FR-017, FR-025)
3. **Given** a saved or edited draft with at least one outstanding question, **when** I choose Send via email, **then** the mail composer receives the company and period subject, latest valid message, approved upload-page guidance and safety wording. It uses the saved email if supplied and leaves the recipient blank otherwise. Kino still shows Not sent and offers neither WhatsApp sending nor a manual sent confirmation. (FR-018, FR-019)
4. **Given** I edited a draft to include an unrelated link or left an item blank, **when** I try to save or open the composer, **then** Kino identifies the offending item and lets me correct it. Closing the drawer returns keyboard focus to the toolbar action. (FR-017, FR-019, FR-023)

### User Story 4 - Decide exceptions, sign off and export (Priority: P1)

As an accountant, I want to make and verify review decisions, then sign off and export the month so I have a complete record of what was checked and why.

**Why this priority**: The accountant decides what can close, and the output must preserve the evidence and reasoning.

**Independent Test**: Seed open and clear rows with linked proof, record each decision type, attempt sign-off before and after clearing the final item, then inspect the CSV and reopen the month.

**Acceptance Scenarios**

1. **Given** an exception, **when** I open Review, **then** I can inspect its details, warnings and evidence, update its accounting category, link or unlink eligible evidence and return to automatic matching. **When** evidence changes, its proof coverage and queue membership are recalculated. (FR-009, FR-010, FR-014)
2. **Given** an open flag, missing-proof item or unexplained ATM withdrawal, **when** I save a valid Resolve, Dismiss or Record assumption decision, **then** the row leaves the open queue and the decision, applicable note and category remain available. A missing required note keeps the exception open. Recorded assumptions are available together on the review screen. (FR-011, FR-015)
3. **Given** an open exception or a check still running for this month, **when** I view the review, **then** sign-off is disabled even if the current open count is zero. **When** the final exception is decided and I confirm sign-off, **then** the saved decisions and signed-off month are available read-only from a second authorized browser session, with Review and Export CSV still available. (FR-020, FR-025)
4. **Given** an imported statement, **when** I export its review, **then** the CSV opens correctly in Excel with one row per transaction for the selected month, including rows outside the current filters and the exact column order specified below. The unsigned export retains open statuses. The signed-off export uses the three specified final statuses and retains the related reasons. (FR-021)

### Edge Cases

- A statement has invalid dates, incomplete columns, empty transactions, contradictory debit and credit values or a running-balance discrepancy. The attempted import leaves the current month intact.
- A processing result finishes after switching company or period. It can affect only the originating company-month. A canceled import leaves that month intact.
- A proof file is saved but its reading service is unavailable. The accountant sees Check failed. After service recovery, Retry check extracts the fields and refreshes affected matches and counts without increasing the supporting-file count.
- A file transfer or its record save fails. The accountant can retry, the incomplete upload remains unavailable, and a successful retry leaves one retrievable original and one record for the retried item.
- Multiple flags on one line contribute one open row. Missing or partial proof takes precedence over a warning for the open category. A clear bank fee contributes to completeness and appears in the Clear view.
- An unsupported, blank or unreadable proof file cannot make a transaction Matched. A stored copy can be replaced from Month-end review. Quotations remain ineligible as payment proof.
- Changing or removing evidence can reopen an unsigned decision that depended on it. An existing unrelated decision stays intact.
- No open item is eligible for a new request. The toolbar presents the existing draft where applicable or makes the empty state clear. Saving a draft or opening the email composer leaves delivery unverified.
- A signed-off month is reopened or a pending mutation completes after sign-off. Review and download remain available and the signed records stay unchanged.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001** (PRD p. 18) — Month-end review MUST identify the active company and CIMB account context and provide separate month and year selectors in both empty and populated states. Data and actions MUST stay within the selected company-month, including during processing and after reopening. An unused month MUST show zero transactions and supporting documents and offer upload.
- **FR-002** (PRD FR-01, FR-04) — Upload files MUST offer Bank statement and Supporting files / proof as separate paths. The proof path MUST accept batches of PDF, JPG/JPEG and PNG without requiring sorting or renaming, up to 60 current supporting files per company-month. Proof uploaded without a statement MUST increase only the supporting-document count and offer entry to Documents when that page is available.
- **FR-003** (PRD FR-04) — The statement path MUST accept one CIMB six-column CSV (Date, Description, Reference, Money out, Money in, Balance) or one supported selectable-text CIMB PDF with equivalent transaction data. It MUST offer a CSV template and direct the accountant to it for scans and unsupported layouts.
- **FR-004** (PRD FR-04) — Kino MUST require at least one bank line and verify that every line has a valid calendar date in the selected period, a description, a positive amount on exactly one side of the transaction and a valid balance. It MUST check that each running balance and the closing balance reconcile to the cent using opening balance plus money in minus money out. If a format omits a separate opening balance, the first line's balance and signed amount establish it. A failed check MUST identify the issue, allow retry and preserve existing records. Success MUST show the statement source and reconciliation.
- **FR-005** (PRD FR-01, FR-04) — Kino MUST show processing status while reading a statement and the current file and total for supporting batches. It MUST provide a visible loading indicator with readable status when reduced motion is enabled. It MUST retain accepted blank or unreadable proof files with Needs attention status and report any upload or persistence failure so the accountant can retry. If a service outage interrupts extraction after a proof file is saved, Kino MUST show Check failed and offer Retry check. Retrying MUST process the same stored original in its existing slot. The failed check supplies no verified evidence.
- **FR-006** (PRD p. 18) — Replacing a statement in an unsigned month MUST require confirmation before changing any existing work. Confirming MUST replace the statement and bank lines, clear the old lines' review decisions, draft and responses and re-check retained proof. Canceling MUST preserve the current records.
- **FR-007** (PRD FR-02) — Processing MUST classify readable proof into sales invoice, delivery order, supplier invoice, receipt, bill, payment voucher, quotation or other. It MUST extract document date, RM total, party, document number and approval-signature presence for vouchers. Kino MUST retain confidence per field and identify low-confidence values so the accountant can re-upload a clearer or corrected copy.
- **FR-008** (PRD FR-03) — Kino MUST set aside quotations, marketing material, exact duplicate files and documents outside the review month and its applicable payment credit window. It MUST retain the file with a plain-language reason. Where evidence is uncertain or cannot establish full coverage, the bank line MUST stay in the appropriate incomplete state.
- **FR-009** (PRD FR-05) — Kino MUST check every bank line and show its evidence state as Matched, Partly matched, Missing proof or No proof expected. Automatic matching MUST use eligible evidence, similar parties, a date within 60 days before payment through three days after and an amount tolerance of RM0.05 inclusive for full coverage. It MUST support several documents covering one line and instalments against one document, with no double-allocation of proof amounts. A full match MUST have linked proof. When multiple plausible proof allocations remain after applying the matching rules, Kino MUST keep the line open under Needs attention and display Multiple possible matches. Manual linking, unlinking, return to automatic matching and replacing proof MUST refresh affected proof coverage and open review counts.
- **FR-010** (PRD FR-07) — Kino MUST show each applicable warning with a plain-language reason. The initial rules are same payee and amount within three days with only one supporting document, a difference greater than RM1 between a bank amount and its allocated evidence, a payment voucher without a detected approval signature, and an outgoing payment above both RM5,000 and three times the selected month's median outgoing payment.
- **FR-011** (PRD FR-08) — Missing and partly matched rows MUST offer relevant fallback evidence from these options: supplier copy, bank transfer record, supplier statement or internal payment voucher signed by a director. The accountant MUST be able to record a line-specific assumption and see all recorded assumptions together for client agreement.
- **FR-012** (PRD FR-06, p. 19) — The summary MUST show total, clear and unique Needs attention counts. Count each line once in either clear or Needs attention. Display completeness as clear divided by total, rounded to the nearest whole percent. Two clickable cards MUST show Clear and Needs attention. The category selector MUST expose the following additional counts. Matched counts every fully matched line, including open matched lines with flags. Missing proof counts open missing or partial lines. Flagged counts open matched lines with warnings. Assumed counts lines with a recorded assumption.
- **FR-013** (PRD FR-11, p. 19) — The table MUST offer Needs attention (default), Clear and All transactions views, with All categories, Flagged, Missing proof and Payment purpose filters. A line needs attention if a warning, incomplete proof or payment purpose still calls for an accountant decision. Open matched rows with warnings belong to Flagged, open missing or partial rows to Missing proof, and open ATM withdrawals requiring explanation to Payment purpose. A row with ambiguous proof stays missing or partial until the accountant verifies its evidence, so it appears under Missing proof. Bank fees with no proof or decision required are clear. All transactions MUST show every line with open rows first. Search and category filters MUST update the visible result count while the Needs attention badge retains the month's unique open count. Show date, transaction description and reference, signed RM amount, status and review reason. Review MUST be the sole row action.
- **FR-014** (PRD FR-05, FR-11) — Review MUST show the selected line, its linked evidence, the reason for its current proof state and every relevant warning. For an ambiguous match, it MUST also show the candidate evidence. Before sign-off, it MUST allow manual link management, restoration of automatic matching, category selection and entry of a review note. The category choices MUST match the PRD Data list.
- **FR-015** (PRD FR-07, FR-08, FR-11) — The accountant MUST be able to Resolve, Dismiss or Record assumption. Dismiss and Record assumption MUST require a non-blank note. Resolving an open row MUST require available recorded verification or a resolution note. Saving a decision MUST update the row and summary and retain its category, decision and reasoning. When a later evidence change invalidates the decision's basis in an unsigned month, the affected row MUST return for review if a decision is still needed.
- **FR-016** (PRD FR-09, p. 18) — The review toolbar MUST provide Draft client request or View client request with the purple/pink AI icon. It MUST open a right-side drawer for one grouped message for the active company-month. Drafted items MUST come from open transactions, carry the review category and specify the amount, date, counterparty and requested evidence, signature or answer in plain English.
- **FR-017** (PRD FR-09, p. 18) — The drawer MUST allow the accountant to edit and remove each item with a trash control beside the transaction label, add outstanding items without duplicating them and save the draft. When an included transaction is resolved, the drawer MUST preserve its saved wording and label the question Already resolved. Saved edits MUST appear on reopening and on the future Client request page for the same company-month. Blank items MUST be corrected or removed before saving or email handoff. A draft edit MUST leave the review decision and open status unchanged.
- **FR-018** (PRD FR-09, p. 18) — Send via email MUST open the accountant's email app with the active company's saved email when present, a subject with company and period, and the latest valid grouped message. Only items whose transactions are still open at handoff may enter the email. If none remain, the drawer MUST explain that there are no outstanding questions and keep Send via email disabled. An empty contact email MUST leave the To field blank for the accountant. Saving or opening the composer MUST leave the status at Not sent when Kino has no recorded send. WhatsApp MUST be disabled and there MUST be no manual Mark as sent control.
- **FR-019** (PRD FR-10) — Every prepared request MUST retain its transaction identifying details, include the wording “We will never ask for passwords, OTPs, bank logins or payments.” and direct the client to their own known upload page. When no approved page address is available, it MUST refer to the usual upload page without adding a link. Kino MUST identify and prevent unrelated links in the outgoing draft.
- **FR-020** (PRD FR-11) — Sign off MUST be available only for a populated month after all checks for that company-month finish and the recalculated unresolved count is zero. Kino MUST ask for confirmation and recheck both conditions at confirmation, persist sign-off and prevent subsequent edits, uploads, replacements or draft edits for that month. Existing records MUST remain available for inspection and export.
- **FR-021** (PRD FR-12) — Export CSV MUST include one row per bank line in the current company-month irrespective of the active filter, using the PRD Data column order: Date, Description, Reference, Money out (RM), Money in (RM), Category, Document type, Document number, Status, Flags, Notes and assumptions. Multiple evidence values MUST remain readable in the same row. In a signed-off export, Status MUST be matched, assumed or resolved. Other clear outcomes, such as dismissed or a fee requiring no proof, MUST export as resolved with their reasons retained. Before sign-off, an export MUST also preserve open statuses.
- **FR-022** (PRD pp. 9–11) — The unsigned Seng Hin Trading November 2026 workspace MUST offer a pre-processed sample that can be loaded when live processing is unavailable. The sample MUST stay within that company-month. Kino MUST require explicit confirmation before replacing any existing records with the sample, and MUST preserve the November sample acceptance example.
- **FR-023** (PRD pp. 11, 18) — The page MUST follow the supplied screenshots: dark workspace sidebar, white breadcrumb bar, period selectors, title and actions, dark completeness banner, two summary cards, and a transaction panel with client request, filters and table. It MUST support keyboard operation with visible focus, readable status and selection cues independent of colour. Closing the upload options or a review dialog or drawer MUST return focus to its invoking control.
- **Clean data** — In an unsigned review, show Clean data beside Try sample month when the sample is available. Confirm the selected company and month before permanently clearing its transactions, drafts, decisions and uploaded originals. Return to the empty upload view after success.
- **FR-024** (MVP clarification of PRD FR-13) — The MVP MUST use synthetic statements, proof and company data. The upload interface MUST instruct the accountant to use synthetic files only. Model calls MAY use those inputs without masking. Masking and Privacy preview are deferred to the scope for real-record processing.
- **FR-025** — Kino MUST persist company-month records in the hosted workspace and retain accepted uploaded statement and proof originals with their file records. The designated accountant MUST be able to reopen the records and retrieve the original files from a different browser or device using the same account. Kino MUST confirm upload success only when both the original and its file record are available. Retrying a failed upload MUST avoid duplicate records for items already confirmed in that batch.
- **FR-026** — In an unsigned month, the accountant MUST be able to re-upload a bank statement using the confirmation in FR-006, retry failed uploads, or choose an existing supporting file for replacement from Upload files. A successful proof replacement MUST keep the prior file available for inspection, exclude it from future matching, and recalculate affected matches and counts with the replacement. It uses the same slot toward the current-file cap. If the replacement fails, the prior file remains current.

### Key Entities

- **Company-month review** — Selected company and month/year, statement source, balances, transactions, proof, draft and sign-off state.
- **Bank line** — Statement date, description, reference, money in/out and running balance, accounting category, proof state, review status and reasoning.
- **Supporting document** — Original file, document type, extracted fields with confidence, signature status and any set-aside reason.
- **Proof allocation** — Link from a bank line to one or more supporting documents with amount coverage and automatic or manual origin.
- **Warning and decision** — Warning type and reason, open or closed review state, accountant outcome and note or assumption.
- **Client request draft** — Company-month message with grouped line-specific questions, current draft status and an unverified email handoff.

### November Sample Acceptance Example

| Check | Expected for Seng Hin Trading, November 2026 |
| --- | --- |
| Summary | 38 total, 33 clear, 5 need attention, 87% complete |
| Category counts | Matched 33, Missing proof 3, Flagged 2, Assumed 1 |
| Default queue | 5 rows: Flagged 2, Missing proof 3, Payment purpose 0. All transactions shows all 38, with the five open rows first. |
| Soon Lee Industrial | The RM1,180 payment on 17 Nov has the invoice and displays Flagged. The RM1,180 payment on 18 Nov displays Missing proof. Both can show a possible-duplicate reason. |
| Kwan Engineering | One Flagged row for the RM6,500 payment, explaining the unsigned voucher and the unusually large amount. |
| Ah Seng Hardware | The RM2,400 payment is Missing proof. The quotation is set aside. |
| Marketplace payout | The RM3,812.40 credit is partly matched to RM3,920 in invoices. It shows a RM107.60 mismatch reason and appears under Missing proof. |
| ATM and bank fee | The RM450 withdrawal has a recorded petty-cash assumption. The RM12 bank fee is clear with No proof expected and appears in the Clear view. |

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001** — Using a synthetic month of about 40 lines and 50 proof files, the accountant reaches the populated review in under five minutes from the start of upload, with 100% of bank lines imported correctly and the balance reconciled.
- **SC-002** — Against the synthetic answer key, at least 90% of documents are classified correctly and at least 90% of expected bank-line proof assignments are correct. Zero lines with absent proof are shown as Matched.
- **SC-003** — All four planted irregularity types and every expected flagged line are detected against the answer key, with no more than two falsely flagged clean lines. The November sample reproduces every expected count and classification in the example above.
- **SC-004** — In at least 4 of 5 representative accountant walkthroughs, the user edits and saves one request from the queue without assistance. Every included question identifies the amount, date, counterparty and next action, and the email handoff leaves the request Not sent.
- **SC-005** — Every tested month with an open exception blocks sign-off. After all five November exceptions are decided, sign-off succeeds and the Excel-readable export contains all 38 transactions and 11 columns.
- **SC-006** — For a hosted test month with one accepted statement and two proof uploads, a second authorized browser session can retrieve all three original files and open the saved transactions, proof metadata, review decisions, draft and sign-off state.

## Assumptions

- [Initial Setup](../001-initial-setup/spec.md) provides the active company profile, primary contact, hosted workspace, authorization boundary and saved selection. This page owns the period selectors, file intake, transaction checks, review and request drawer. Hosted persistence follows the [Kino constitution](../../.specify/memory/constitution.md).
- Re-uploading from Month-end review is the MVP path for correcting proof. Direct field editing and restoration controls belong to the separate Documents page. The standalone Client request page, client phone upload page, Activity, scheduled collection and reminders, and learning from prior months have separate page scope.
- Statement support is one CIMB monthly format in RM. Additional banks, direct messaging, confirmed delivery and direct accounting-system posting are future features. The client receives messages from the accountant's mail app.
- The PRD's p. 19 count example is the acceptance baseline for the pre-processed sample. Accuracy and timing for fresh imports are measured separately against a labelled synthetic answer key. The reference ZIP is an upload sample, while the reference's in-app sample includes additional files and prefilled decisions.
- The PRD governs processing and accuracy where the prototype demonstrates a smaller workflow. For example, readable phone photos are expected to be classified and checked.
- The reference makes CSV export available after import. The signed-off export uses the three status values in the PRD and retains the reason for clear outcomes such as a dismissed warning or a bank fee.
