# Acceptance walkthrough

Follow the [root setup instructions](../../README.md) to run the application against local D1 and R2. Sign in as the configured synthetic accountant. Verify that another identity cannot open the workspace or its files.

1. Open the smiling button before importing. Ask what Kino can do, then ask for a meeting agenda.
2. Load Seng Hin Trading’s November sample. Confirm 38 bank rows, 48 documents, five open rows and four warning types.
3. Ask about the two RM 1,180 payments, open both rows and their invoice, and ask what to request about the same payments.
4. Ask about the RM 2,400 Ah Seng payment, edit a proposed question, remove another, and apply the draft twice. Inspect the saved items and single application activity entry.
5. Change company or evidence while a response is pending. Verify that the previous run cannot appear in the new workspace.
6. Upload synthetic statement and proof, retrieve the authorized original, and compare the refreshed checker results. Inspect the privacy preview and try provider failure and retry.

Run the documented automated suites and Worker build. Live-model checks use a configured server-side key and synthetic data.

## Verification on 5 December 2026

The local Worker build, D1 migrations, unit tests and controlled browser checks passed. The compiled Worker browser test uses the actual UI, route handlers, local D1 and R2. It simulates the outbound OpenAI response so the November evidence, editable draft, reload, and authorized file checks can run without credentials. Run it with `npx playwright test --config e2e/worker.config.js` after `npm run build`.

The live browser imported the synthetic CSV and reached OpenAI. The configured model returned HTTP 429 after its daily request allowance was exhausted. The browser showed **Retry review** and retained the imported rows. Its real-model review, follow-up and applied-draft walkthrough remains pending. The [README](../../README.md) gives the opt-in command to repeat it when capacity is available.
