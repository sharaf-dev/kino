# Kino

Kino is a synthetic accountant workspace for month-end review, evidence, and preparing draft client requests.

The smiling button in the lower right opens Kino. Try **What can you help me with?** before importing, or load Seng Hin Trading’s November 2026 sample and ask why the two RM 1,180 payments were flagged. The answer can open the actual bank rows and their proof. **Use draft** brings edited questions into the client request for the accountant to review and approve.

## Run locally

Use Node.js 22.13 or newer. From the repository root, run:

```sh
npm ci
node -e "const fs = require('node:fs'); fs.copyFileSync('.env.example', '.dev.vars', fs.constants.COPYFILE_EXCL)"
npm start
```

The copy command preserves an existing local configuration. Set `OPENAI_API_KEY` in `.dev.vars` before starting the server. `OPENAI_MODEL` overrides the default `gpt-5-mini`. Restart the server after changing these values. Use the URL printed by the server and select **Sign in with ChatGPT** to enter as the loopback-only synthetic accountant. The built Worker and development preview share local D1 and R2 data in `.wrangler/state`. The first start builds the Worker configuration and applies pending migrations.

The React interface lives in `frontend/`, the assistant and workspace services in `backend/`, and the Next.js HTTP routes in `app/api/`. D1 holds the saved workspace for each company and month. R2 holds uploaded originals. OpenAI receives masked chat and the evidence returned by read-only tools. A reply’s **What the AI sees** button displays that context.

This assistant release accepts six-column CIMB CSV statements and individual synthetic PDF, JPEG or PNG proof files. Mei can confirm proof fields on upload. Unverified documents enter **Needs attention**. The November sample includes 48 document records and 41 original PDFs, including the Soon Lee invoice and the Ah Seng quotation. The other seven records carry metadata only. Uploaded files open through the same authorized viewer. Automatic PDF/image field extraction belongs to the separate [month-end review specification](specs/002-month-end-review/spec.md).

## Verify

- `npm test` runs Node tests.
- `npx playwright install chromium` installs the browser for `npm run test:browser`.
- `npm run build` emits the Sites Worker in `dist/server/index.js`.
- `npx playwright test --config e2e/worker.config.js` exercises that compiled Worker with isolated local D1 and R2. Only the outbound OpenAI response is simulated.
- `npm run db:migrate` applies pending migrations to the local D1 database.
- `npm run preview:worker` starts the built Worker on loopback. The production artifact expects trusted Sites dispatch identity headers. The local development server supplies mock sign-in and strips incoming identity headers.

For the live-model browser check, start the configured application, set `KINO_BROWSER_URL` to its local URL and `KINO_LIVE_BROWSER=1`, then run `npm run test:browser -- --grep "live provider"`. The test imports a synthetic statement, asks a follow-up, edits and removes proposed questions, and reopens the saved request. The [acceptance walkthrough](specs/003-ai-assistant/quickstart.md) covers the November sample.

Hosted Sites configuration binds `DB` and `BUCKET`. Configure `KINO_ACCOUNTANT_USER_ID` with the intended account’s stable Sites user ID and set `OPENAI_API_KEY` through the Sites runtime secret settings. The workspace denies access if its designated ID is missing.
