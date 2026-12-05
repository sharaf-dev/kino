# Kino

Kino helps an accountant close the month for a small business. Upload a bank statement and its supporting documents, see which transactions still need evidence, and draft questions for the client. Each review belongs to one company and one month.

**Try the hosted app** with the accountant credentials supplied by the demo organizer. Use synthetic documents throughout the demo. Kino sends receipt and invoice contents to OpenAI for extraction without masking personal details. [Open Kino](https://kino-accountant-workspace.foggycoral11.chatgpt.site/login)

## Walk through a month-end review

1. **Choose a starting point.** For a quick tour, select **Seng Hin Trading Sdn Bhd → November 2026 → Try sample month**. The sample opens with 38 transactions, five needing attention. To see the import happen live, create a demo company in **Company setup**, select **November 2026**, and unpack the [November demo files](design-reference/november-sample-files.zip).
2. **For a fresh import, upload the statement and proof.** Under **Upload files**, choose `November-CIMB.csv` as the bank statement and the PDFs as supporting files. Keep the review open while the checks run. Bank statements can also be selectable-text PDFs. For a scan-only statement, use the CSV template. Supporting receipts and invoices can be PDFs or images.
3. **Inspect a transaction.** Open **Needs attention** and click **Review** on a row. Check the reason and linked evidence. Leave an unresolved item open to see how Kino turns it into a client question.
4. **Draft the client request.** Click **Draft client request**, review the questions, and save your edits. **Open email** opens a message in your email application for you to send.
5. **Finish or repeat the demo.** Resolve the remaining items and finish the checks to enable **Sign off**. You can also export the review as CSV. To repeat an unsigned review from scratch, **Clean data** asks you to confirm the company and month before permanently deleting its files and review records.

## How Kino works

![C4 container diagram of the Kino workspace](docs/kino-c4-container.svg)

The React workspace calls authenticated Next.js routes served by Vinext on a Cloudflare Worker hosted through ChatGPT Sites. The Worker parses statement text, reconciles running balances, and matches proof to transactions. For supporting documents, the OpenAI Responses API extracts fields such as the date, counterparty, and amount. Cloudflare D1 stores structured records and sessions. Private R2 storage holds the original uploads and their versions.

## Run locally

Use Node.js 22.13 or later and npm. From the repository root, install the locked dependencies and build the Worker.

```sh
cd web
npm run install:ci
npm run build
```

Create an ignored `web/.dev.vars` file. Set `KINO_USERNAME`, `KINO_PASSWORD_HASH`, and a stable `KINO_WORKSPACE_ID`. The local setup guide includes a command to generate a salted verifier from a password you choose. Add `OPENAI_API_KEY` for live receipt reading. The preprocessed sample works without a model key. [Local credential setup](specs/001-initial-setup/quickstart.md#local-setup)

For a **fresh local database**, run the following from `web/` in a POSIX shell. For an existing database, apply only pending migrations in order. [Migration and preview guide](web/README.md)

```sh
for migration in drizzle/[0-9]*.sql; do
  node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js \
    d1 execute DB --local --config dist/server/wrangler.json \
    --persist-to .wrangler/state --file "$migration" || break
done
```

After all migrations succeed, run `npm run dev`, open the URL printed in the terminal, and visit `/login`. Sign in with the local username and the password used to generate the verifier.

## Find your way around the repository

| If you want to… | Start here |
| --- | --- |
| Understand the product and its data-handling rules | [Product requirements](Kino-PRD.pdf) · [Project constitution](.specify/memory/constitution.md) |
| Understand the implemented pages | [Initial setup spec](specs/001-initial-setup/spec.md) · [Month-end review spec](specs/002-month-end-review/spec.md) |
| Change a screen or API route | [React workspace and review components](web/src/ui/) · [App routes](web/app/) |
| Trace a statement, receipt, or review decision | [Server-side review logic](web/src/server/review/) · [Review API contract](specs/002-month-end-review/contracts/review-api.md) |
| Inspect storage or verify a change | [Database schema](web/db/schema.ts) · [Review verification guide](specs/002-month-end-review/quickstart.md) |
