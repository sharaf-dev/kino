# Acceptance walkthrough

Follow the [root setup instructions](../../README.md) to run the application against local D1 and R2. Sign in as the configured synthetic accountant. Verify that another identity cannot open the workspace or its files.

1. Open the smiling button before importing. Ask what Kino can do using **Enter** to send. Try a meeting-agenda request and check that Kino explains its scope and suggests how to get started with the month. Use **Shift+Enter** to add a second line to a question and send it with the button.
2. Load Seng Hin Trading’s November sample. Confirm 38 bank rows, 48 documents, five open rows and four warning types.
3. Ask about the two RM 1,180 payments, open both rows and their invoice, and ask what to request about the same payments.
4. Ask about the RM 2,400 Ah Seng payment, edit a proposed question, deselect another, and select **Use draft**. Save in the existing client request editor. Reload and reopen the request to verify the edit and removal. Opening the proposal again must preserve saved wording and omissions.
5. Change company or evidence while a response is pending. Verify that the previous run cannot appear in the new workspace.
6. Upload synthetic statement and proof, retrieve the authorized original, and compare the refreshed checker results. Inspect the privacy preview and try provider failure and retry.

Run the documented automated suites and Worker build. Live-model checks use a configured server-side key and synthetic data.

## Signed-in review application

The authenticated application uses its existing review records and original-file routes. Both compiled Chromium scenarios passed with a simulated provider. The November walkthrough opened the two Soon Lee bank lines and the original invoice, checked the Ah Seng quotation link and masked context, edited one proposal, omitted another, and reopened the saved draft after reloading. A fresh sign-in restored the chat. A separate scenario uploaded a synthetic one-row CIMB CSV, observed the automatic review, and saved an edited request.

Both scenarios also passed with the real NVIDIA-hosted Inkling 2 Small model in 8.1 minutes. The November review reported 38 transactions, 48 documents, five open rows and all four warning types. Chromium verified both cited follow-ups, the masked privacy preview and the saved edits. A real CSV upload triggered a fresh review and produced an editable request that survived reload. The web suite passed 137 tests and the original regression suite passed 59. D1 regressions cover changing the selected workspace before and during a provider call, draft-only revisions, provider errors, retry and scoped cleanup. See the [root guide](../../README.md#verify-the-assistant) for repeatable commands.

## Standalone prototype verification on 5 December 2026

The production Worker built and the TypeScript check passed. Four browser scenarios covered local help, stale responses, draft conflicts, manual review and sign-off. The compiled Worker suite exercised the November UI, D1 records, R2 originals, masking and draft persistence with a simulated NVIDIA endpoint. Run it with `npx playwright test --config e2e/worker.config.js` after `npm run build`.

A separate browser run used the real NVIDIA developer endpoint and `nvidia/nemotron-3.5-lightning-30b-a3b`. Importing a two-payment synthetic CSV started one review. The RM 42 follow-up linked the payment and proposed a client question. The accountant edited that question, removed the other one and applied the draft. Reloading reopened the saved edit, and the activity list contained one application entry. The [README](../../README.md) includes the command to repeat this check.

The live November sample review reported 38 bank rows, 48 documents and five open rows. Its answer covered all four planted flag types and proposed five client questions. The Soon Lee follow-up cited both RM 1,180 lines and the single supplier invoice, whose original opened as a PDF. The Ah Seng Hardware follow-up cited the RM 2,400 bank payment and quotation and proposed an editable request for an invoice or receipt.

## Inkling 2 Small verification on 5 December 2026

The live browser imported two synthetic payments and retried the review after the initial 60-second deadline expired. NVIDIA returned an Inkling review of both bank rows. A follow-up cited the RM 42 row. The accountant edited its proposed question, removed the second question, and reopened the saved request after a reload. Applying it created one activity entry.

A live Inkling call on the November fixture finished in 156 seconds. It returned the checker’s counts of 38 bank rows, 48 documents and five open rows, described all four warning types, and produced one question for each open bank row. Inkling now has a three-minute deadline for a complete review or chat turn.

With the revised deadline, the opt-in browser suite completed a fresh CSV import, review, cited follow-up, draft edit and reload using Inkling. All five browser scenarios passed. The compiled Worker test and 52 unit tests also passed.

Live Inkling follow-ups on the November fixture also passed. The RM 1,180 answer cited both bank rows and their single supplier invoice. The RM 2,400 answer cited the Ah Seng Hardware payment and quotation and drafted a request for the final invoice or receipt.

## Conversational guidance and keyboard submission

At a 390px viewport, Chromium verified that Enter sent one question, Shift+Enter inserted a line break, and the Send button submitted a separate question. A blank question, a held key, an Enter used for text composition, and a second Enter while a reply was pending sent no additional requests. Kino greeted the accountant, explained how to get started, and redirected a meeting request to month-end work.

A live two-line question about a synthetic RM 42 payment sent once and cited the correct bank row. With the revised wording, Inkling described the missing proof in plain English and suggested asking for the receipt or invoice and the purpose of the payment. The links carried the bank row ID. All 55 unit tests, all five browser scenarios, and the separate compiled Worker check passed.
