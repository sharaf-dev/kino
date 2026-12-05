# Verify Month-End Review

Use these checks as the feature lands. Record the observed result with the task. The performance, accuracy and participant thresholds below are acceptance targets. They have yet to be measured for this feature.

## Start a local workspace

1. Use Node 22.13 or later and the repository lockfile. Follow [Initial Setup local configuration](../001-initial-setup/quickstart.md#local-setup) for the synthetic accountant's Kino username, password verifier and workspace key. Keep local credentials in the ignored configuration. For live reading or draft generation, configure the server-side model credential through the planned provider integration.
2. From the repository root, install and build the existing Sites app.

   ```sh
   cd web
   npm run install:ci
   npm run build
   ```

3. Check the Worker output at `dist/server/index.js` and its generated `dist/server/wrangler.json`. The completed file intake slice requires the D1 database and the review-originals R2 binding. In the same shell, apply each **pending** migration to local D1 in journal order. Enter a committed SQL path such as `drizzle/0000_workspace.sql` when prompted. Repeat the block for each pending migration.

   ```sh
   printf 'Pending migration path: '
   read -r migration_path
   node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file "$migration_path"
   ```

4. Run `npm run dev`, open the printed URL, visit `/login` and sign in. Open `/month-end-review`. Use an unused synthetic company-month for upload and failure checks. Reserve the unsigned primary Seng Hin Trading November 2026 workspace for the preprocessed sample.

## Choose the fixture for the check

- **Preprocessed sample.** Select Seng Hin Trading, November 2026, then **Try sample month**. Verify that it works when model processing is unavailable. In a populated unsigned sample month, first cancel replacement and check the prior state, then confirm in a disposable workspace. Compare results with the [sample acceptance example](spec.md#november-sample-acceptance-example).
- **Fresh import.** Unpack the [synthetic November files](../../design-reference/november-sample-files.zip) into a temporary folder. Submit `November-CIMB.csv` through **Bank statement** and upload the proof PDFs through **Supporting files / proof**. The design's preprocessed data includes additional evidence and prefilled decisions. Use a versioned, independently labelled synthetic fixture with about 40 bank lines and 50 proof files for timing and accuracy. Freeze the expected lines, balances, document types, fields, allocations, absent-proof lines and flagged-line reasons before running it.

## Feature acceptance

| Criterion | Action and evidence to record |
| --- | --- |
| SC-001 · fresh import | Start the timer when upload begins. Stop when the accountant can inspect the populated review with checks complete. Record file and line counts, elapsed time, expected and actual closing balances, and the number of lines matching the input in sequence, to the cent. Target under five minutes with 100% correct lines and reconciled balance. |
| SC-002 · model and allocation accuracy | Run the versioned Promptfoo evaluation delivered with the model slice against the labelled fixture. Assert types and extracted fields, then compare the resulting application allocations against expected bank-line assignments including multi-document and instalment cases. Record fixture, model and prompt versions, numerators and denominators, and individual discrepancies. Require at least 90% correct document classifications, at least 90% correct expected assignments, and zero absent-proof lines marked Matched. |
| SC-003 · flags and sample | On the labelled fresh fixture check the duplicate, amount mismatch, unsigned voucher and unusually large payment rules. Record each expected flagged line and reason, plus the count of clean lines flagged. Require detection of every expected line and all four types, with at most two falsely flagged clean lines. Separately inspect the preprocessed sample. Expect 38 total, 33 clear, five open, 87% complete. Category filters show 33 matched, three missing, two flagged and one assumed. Check both Soon Lee rows, Kwan's two warnings on one row, Ah Seng's quotation, the marketplace shortfall, the ATM assumption and the clear bank fee against the sample table. |
| SC-004 · request usability | Give five representative accountants separate equivalent unsigned sample states. Ask each to edit and save a request from the queue. Record anonymous participant number, completion and assistance. At least four must finish independently. Inspect each included question for date, amount, counterparty and next action. Open email, inspect the subject, recipient, latest text and required safety sentence, then close the composer. The app must still show Not sent. |
| SC-005 · close and export | Try sign-off with each of the five open sample rows still in play as you work through them. Resolve all five through Review, supplying required notes. Confirm sign-off. Open Export CSV in Excel from a filtered view and count 38 data rows plus the header, with the 11 columns in FR-021 order. Inspect matched, assumed and resolved status mappings and retained reasons. Reopen the signed month and verify its actions are read-only except inspection and export. |
| SC-006 · hosted durability | In a disposable hosted synthetic month, upload one statement and two proof files. Record local byte hashes with `shasum -a 256`, save a draft and review decision, finish checks, resolve open issues and sign off. In a fresh browser profile, sign in to the same Kino account, select the same company-month, verify the transactions, proof metadata, decision, draft and sign-off, then download all three originals and compare their hashes. Keep only synthetic IDs, hashes and results in review evidence. |

## Focused checks by task

Choose the row for the behavior the task changes. Run destructive scenarios on disposable synthetic records.

| Change | Focused verification |
| --- | --- |
| Intake and recovery | Upload proof before a statement. Check file-level progress, readable reduced-motion status, the synthetic-only notice and slot counts. Reject an over-cap batch and verify existing slots. Try an invalid balance, an out-of-period CSV and a scanned statement. Import a supported selectable-text statement PDF. Cancel and confirm statement replacement, verifying retained proof and cleared old decisions and draft on confirmation. Retry a failed transfer or D1 save and confirm exactly one retrievable original per accepted item. |
| Reading and replacement | Upload readable and unreadable synthetic photos. Interrupt the local reading service after persistence. Verify **Check failed**, unchanged current slot count, and no verified evidence from the file. Restore service and use **Retry check** on the same original. Replace one proof, inspect both versions and verify the older version cannot match. A failed replacement must preserve the current file. |
| Allocation, filters and decisions | Exercise inclusive date and amount limits, partial coverage, duplicate files and competing plausible candidates. Verify the ambiguous line appears under Missing proof with **Multiple possible matches**. Link a candidate manually, unlink it and restore automatic matching. Check that only dependent decisions reopen. Search and page through All transactions, comparing unique rows and the full-queue badge. |
| Request drawer | Edit, remove, add and save an item. Resolve its underlying transaction. Reopen the saved draft and verify its edited wording and **Already resolved** label, and that email excludes that item. Resolve all remaining draft items and verify send is disabled. Reject a blank question and an unrelated link. With no approved URL, use the usual-upload-page wording. Test keyboard focus returning to the opener. |
| Sign-off race and isolation | Attempt sign-off while a proof check runs and open count is zero. Verify the final check recalculates eligibility. From a second authorized tab start a mutation before confirming sign-off in the first. Confirm the server rechecks current state and that no late write can alter a signed month. Change company or period during a check and verify only the original scope changes. |
| File authorization and accessibility | Request an original directly when signed out and after logout. Try a valid file ID under another company's or period's route. Verify no bytes or file metadata are disclosed. Exercise upload, table, Review and request drawer with keyboard and visible focus. Check that statuses are readable without color. |

## Task handoff and deployment

Each implementer records the task ID, fixture, action and observed result, corrects any failure and commits the task. At the end of a phase the orchestrator builds, deploys and verifies that phase on the existing [Kino Site](https://kino-accountant-workspace.foggycoral11.chatgpt.site/login). Apply additive D1 migrations in release order. Record participant and live-model measurements as pending when the necessary people or service are unavailable.

## Observed acceptance · 5 December 2026

The existing Kino Site received the upload, queue, request and closure phases as separate releases. Use synthetic data only. File intake currently accepts up to 16 MiB per original to bound the Worker's in-memory multipart and proof-processing buffers.

| Criterion | Observed result |
| --- | --- |
| SC-001 · import speed and reconciliation | The built Worker parsed all 38 archive CSV transactions and reconciled RM28,450.00 opening to RM9,840.90 closing. It also parsed a selectable two-page PDF. A hosted disposable import reconciled to RM950.00. The timed, live approximately 40-line/50-proof import remains pending a model credential. |
| SC-002 · reader and assignment accuracy | Promptfoo ran the production matcher against labelled synthetic readings and reproduced 40/40 assignments, with zero false matches on four absent-proof lines. The live reader has no configured API key. Its outage run returned retryable failures for all 50 inputs. Production document-type accuracy, combined live assignment accuracy and calibration of the provisional 0.85 confidence threshold remain unmeasured. |
| SC-003 · warnings and sample | On labelled readings the production rules detected duplicate 2/2, amount mismatch 2/2, unsigned voucher 1/1 and unusually large payment 1/1, with zero falsely flagged clean lines. The hosted November demo returned 38 total, 33 clear, five open and 87% complete. Its tiles returned 33 matched, three missing, two flagged and one assumed. All five exception details opened through the API; a real Chrome session opened and dismissed the transaction drawer. |
| SC-004 · client request | A hosted QA month generated a grounded fallback suggestion, saved an edited question and reopened the same text from a second session. Email preview included the latest edit and required safety sentence. Status stayed Not sent. Representative accountant walkthroughs conducted: 0/5. The unassisted usability threshold remains pending. |
| SC-005 · closure and export | A built disposable Worker denied sign-off while an issue or active upload remained. All five November exceptions were decided. Excel opened the signed CSV with range A1:K39 (header plus 38 transactions). It contained 31 matched, five resolved and two assumed entries for those decisions. A competing sign-off and write produced one winner. Replacing evidence in a separate unsigned scenario reopened only the dependent decision. |
| SC-006 · hosted durability | In the dedicated primary/2098-10 QA month, a second authorized session retrieved the statement and two deliberately blank proofs byte-for-byte. After sign-off it reopened the resolved decision, proof metadata, signed status and original edited draft. The saved question showed Already resolved and was excluded from email. A signed write returned 409 and CSV export remained available. The November demo was left unsigned. |

The public Kino login and review page are live on Site version 16. The OpenAI Developers plugin was not installed and the hosted OPENAI_API_KEY was absent on the final check. The preprocessed sample and grounded request fallback work in that configuration.
