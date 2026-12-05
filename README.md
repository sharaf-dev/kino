# Kino

Kino helps an accountant close the month for a small business. Upload a bank statement and its supporting documents, see which transactions still need evidence, and draft questions for the client. Each review belongs to one company and one month.

**Try the hosted app** with the accountant credentials supplied by the demo organizer. Use synthetic documents throughout the demo. Kino sends receipt and invoice contents to OpenAI for extraction without masking personal details. [Open Kino](https://kino-accountant-workspace.foggycoral11.chatgpt.site/login)

## Walk through a month-end review

1. **Choose a starting point.** For a quick tour, select **Seng Hin Trading Sdn Bhd → November 2026 → Try sample month**. The sample opens with 38 transactions, five needing attention. To see the import happen live, create a demo company in **Company setup**, select **November 2026**, and unpack the [November demo files](design-reference/november-sample-files.zip).
2. **For a fresh import, upload the statement and proof.** Under **Upload files**, choose `November-CIMB.csv` as the bank statement and the PDFs as supporting files. Keep the review open while the checks run. Bank statements can also be selectable-text PDFs. For a scan-only statement, use the CSV template. Supporting receipts and invoices can be PDFs or images.
3. **Inspect a transaction.** Open **Needs attention** and click **Review** on a row. Check the reason and linked evidence. Leave an unresolved item open to see how Kino turns it into a client question.
4. **Ask Kino about the evidence.** In the local app, open the smiling button at the bottom right. Try “Why were the two RM 1,180 payments flagged?” or “What should I request for the RM 2,400 hardware payment?” Open a cited bank line or original document directly. Enter sends and Shift+Enter adds a line. **What the AI sees** shows the masked material used for that answer.
5. **Draft the client request.** Edit or deselect proposed questions in chat, click **Use draft**, then **Save draft** in the request editor. You can also use **Draft client request** directly. **Open email** opens a message in your email application for you to send.
6. **Finish or repeat the demo.** Resolve the remaining items and finish the checks to enable **Sign off**. You can also export the review as CSV. To repeat an unsigned review from scratch, **Clean data** asks you to confirm the company and month before permanently deleting its files, review records and assistant conversation.

## How Kino works

![C4 container diagram of the Kino workspace](docs/kino-c4-container.svg)

The React workspace calls authenticated Next.js routes served by Vinext on a Cloudflare Worker hosted through ChatGPT Sites. The Worker parses statement text, reconciles running balances, and matches proof to transactions. For supporting documents, the OpenAI Responses API extracts fields such as the date, counterparty, and amount. Cloudflare D1 stores structured records and sessions. Private R2 storage holds the original uploads and their versions.

## Run locally

Use Node.js 22.13 or later and npm. From the repository root, install the web dependencies.

```sh
npm run install:ci
```

Create an ignored `web/.dev.vars` file. Set `KINO_USERNAME`, `KINO_PASSWORD_HASH`, and a stable `KINO_WORKSPACE_ID`. The local setup guide includes a command to generate a salted verifier from a password you choose. Add `OPENAI_API_KEY` for live receipt reading. The preprocessed sample works without a model key. [Local credential setup](specs/001-initial-setup/quickstart.md#local-setup)

Set `NVIDIA_API_KEY` in the same server-only file for live chat. The default model is `thinkingmachines/inkling-2-small`. Basic help and the manual review work without this key. The assistant sends masked text and uses three read-only tools for the month's totals, open exceptions and transaction evidence. Original files stay in the review application's private storage. [NVIDIA Inkling 2 Small](https://build.nvidia.com/thinkingmachines/inkling-2-small)

```sh
npm start
```

The launcher prepares the local bindings, applies pending migrations to the web app's D1 database and starts Vinext on loopback. Sign in at the printed URL and visit `/month-end-review`. Source changes reload automatically. To exercise a compiled artifact, use `npm run build` and the browser checks below. `npm run preview:worker` starts the standalone Wrangler preview.

Chat history follows the signed-in account, company and month across browser sessions. Adding evidence moves superseded replies under **Earlier evidence**. A later answer uses the current records. The original standalone prototype remains available through `npm run legacy:start`, with its own local data and configuration.

## Verify the assistant

Run `npm test` for the web app and `npm run legacy:test` for the original checker and shared-provider regressions. The compiled browser workflow uses an isolated local D1 database, private R2 storage and a simulated provider by default.

```sh
npm ci
npx playwright install chromium
npm run build
npm run test:browser
```

For the live browser check, set `KINO_LIVE_REVIEW_ASSISTANT=1` in the shell, then run `node --env-file=web/.dev.vars node_modules/@playwright/test/cli.js test --config e2e/review-assistant.config.js`. This sends only the test's synthetic November records to NVIDIA and leaves the demo workspace untouched.

## Find your way around the repository

| If you want to… | Start here |
| --- | --- |
| Understand the product and its data-handling rules | [Product requirements](Kino-PRD.pdf) · [Project constitution](.specify/memory/constitution.md) |
| Understand the implemented pages | [Initial setup spec](specs/001-initial-setup/spec.md) · [Month-end review spec](specs/002-month-end-review/spec.md) |
| Change a screen or API route | [React workspace and review components](web/src/ui/) · [App routes](web/app/) |
| Trace a statement, receipt, or review decision | [Server-side review logic](web/src/server/review/) · [Review API contract](specs/002-month-end-review/contracts/review-api.md) |
| Change chat, evidence lookup or conversation storage | [Assistant backend](web/src/server/assistant/) · [Assistant UI](web/src/ui/review/ReviewAssistant.tsx) · [Review assistant API](specs/003-ai-assistant/contracts/review-integration.md) |
| Inspect storage or verify a change | [Database schema](web/db/schema.ts) · [Review verification guide](specs/002-month-end-review/quickstart.md) |
