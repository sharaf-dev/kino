# Kino

Kino is a synthetic accountant workspace for month-end review, evidence, and preparing draft client requests.

## Run locally

Use Node.js 22.13 or newer. From the repository root, run:

```sh
npm ci
node -e "const fs = require('node:fs'); fs.copyFileSync('.env.example', '.dev.vars', fs.constants.COPYFILE_EXCL)"
npm start
```

The copy command preserves an existing local configuration. Use the URL printed by the server and select **Sign in with ChatGPT** to enter as the loopback-only synthetic accountant. The built Worker and development preview share local D1 and R2 data in `.wrangler/state`. The first start builds the Worker configuration and applies pending migrations. Add a server-side `OPENAI_API_KEY` to your ignored `.dev.vars` for live-model questions. You may set `OPENAI_MODEL` to override the adapter’s default.

## Verify

- `npm test` runs Node tests.
- `npx playwright install chromium` installs the browser for `npm run test:browser`.
- `npm run build` emits the Sites Worker in `dist/server/index.js`.
- `npm run db:migrate` applies pending migrations to the local D1 database.
- `npm run preview:worker` starts the built Worker on loopback. The production artifact expects trusted Sites dispatch identity headers. The local development server supplies mock sign-in and strips incoming identity headers.

Hosted Sites configuration binds `DB` and `BUCKET`. Configure `KINO_ACCOUNTANT_USER_ID` with the intended account’s stable Sites user ID and set `OPENAI_API_KEY` through the Sites runtime secret settings. The workspace denies access if its designated ID is missing.
