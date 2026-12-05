# Kino

Kino is a synthetic accountant workspace for month-end review, evidence, and preparing draft client requests.

The smiling button in the lower right opens Kino. Press **Enter** to send a question or **Shift+Enter** to add a new line. Try **What can you help me with?** before importing, or load Seng Hin Trading’s November 2026 sample and ask why the two RM 1,180 payments were flagged. The answer can open the actual bank rows and their proof. **Use draft** brings edited questions into the client request for the accountant to review and approve.

Chat history follows your signed-in account, company and month across sessions. After you add proof, replace a statement or record a review decision, open **Earlier evidence** in the chat to read the previous conversation. Its privacy previews show what Kino saw at the time. New replies use the latest evidence.

## Run locally

Use Node.js 22.13 or newer. From the repository root, install dependencies and create `.dev.vars` if you are setting up this checkout for the first time.

```sh
npm ci
node -e "const fs = require('node:fs'); fs.copyFileSync('.env.example', '.dev.vars', fs.constants.COPYFILE_EXCL)"
```

Generate an NVIDIA developer API key and set it as `NVIDIA_API_KEY` in the server’s `.dev.vars`. Kino sends it as a Bearer credential to `https://integrate.api.nvidia.com/v1/chat/completions` on NVIDIA’s developer endpoint. [NVIDIA Build model and API access](https://build.nvidia.com/thinkingmachines/inkling-2-small)

Kino defaults to Inkling 2 Small (`thinkingmachines/inkling-2-small`). Set `NVIDIA_MODEL` to `nvidia/nemotron-3.5-lightning-30b-a3b` for Lightning or `nvidia/nemotron-3.5-super-vl-120b-a12b` for Super VL. A request uses the configured model even when the endpoint reaches a limit. [Inkling 2 Small](https://build.nvidia.com/thinkingmachines/inkling-2-small), [Nemotron 3.5 Lightning](https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b/build), [Nemotron 3.5 Super VL](https://build.nvidia.com/nvidia/nemotron-3.5-super-vl-120b-a12b/build)

Run `npm start` after setting the key, then select **Sign in with ChatGPT** at the printed URL to enter as the loopback-only synthetic accountant. The first start builds the Worker configuration and applies pending migrations. Restart after changing the provider settings.

For an existing local or hosted installation, set `NVIDIA_API_KEY` and optionally `NVIDIA_MODEL`. Older provider settings can stay in a shared environment for other features. Keep the existing D1 and R2 bindings and the local `.wrangler/state` directory to preserve companies, review state, drafts, chat history and originals.

The React interface lives in `frontend/`, the assistant and workspace services in `backend/`, and the Next.js HTTP routes in `app/api/`. D1 holds the saved workspace for each company and month. R2 holds uploaded originals. NVIDIA NIM receives masked chat and evidence returned by read-only tools. A reply’s **What the AI sees** button displays the context sent to the provider.

This assistant release accepts six-column CIMB CSV statements and individual synthetic PDF, JPEG or PNG proof files. Mei can confirm proof fields on upload. Unverified documents enter **Needs attention**. The November sample includes 48 document records and 41 original PDFs, including the Soon Lee invoice and the Ah Seng quotation. The other seven records carry metadata only. Uploaded files open through the same authorized viewer. Automatic PDF/image field extraction belongs to the separate [month-end review specification](specs/002-month-end-review/spec.md).

## Verify

- `npm test` runs Node tests.
- `npx playwright install chromium` installs the browser for `npm run test:browser`.
- `npm run build` emits the Sites Worker in `dist/server/index.js`.
- `npx playwright test --config e2e/worker.config.js` exercises that compiled Worker with isolated local D1 and R2. The test simulates the outbound NVIDIA responses and requires no developer key.
- `npm run db:migrate` applies pending migrations to the local D1 database.
- `npm run preview:worker` starts the built Worker on loopback. The production artifact expects trusted Sites dispatch identity headers. The local development server supplies mock sign-in and strips incoming identity headers.

For the live NVIDIA NIM browser check, start the application with a valid `NVIDIA_API_KEY`, set `KINO_BROWSER_URL` to the local URL and `KINO_LIVE_BROWSER=1`, then run `npm run test:browser -- --grep "live provider"`. The test expects Inkling 2 Small by default. If the running server uses an override, set `KINO_EXPECTED_MODEL` to that model ID before running the test. The test imports a synthetic statement, asks a follow-up, edits and removes proposed questions, and reopens the saved request. If NVIDIA rate-limits the request, the assistant shows a retry button while the accountant can continue the manual review. The [acceptance walkthrough](specs/003-ai-assistant/quickstart.md) covers the November sample.

Allow up to three minutes for each Inkling 2 Small review or reply before Kino offers a retry.

Hosted Sites configuration binds `DB` and `BUCKET`. Configure `KINO_ACCOUNTANT_USER_ID` with the intended account’s stable Sites user ID, set `NVIDIA_API_KEY` through the Sites runtime secret settings, and optionally set `NVIDIA_MODEL` for either Nemotron override. The workspace denies access if its designated ID is missing.
