# Validate Initial Setup

Run these checks after implementation. Commands assume the portable Sites Vinext starter in `web/`, Node 22.13 or later, npm, and the committed lockfile and migrations. Use the starter-supported Node release recorded by the foundation task. Configure KINO_USERNAME, KINO_PASSWORD_HASH and KINO_WORKSPACE_ID in the ignored local `web/.dev.vars`. For a previously initialized deployment retain the existing D1 owner key. Generate a separate random local password and salted verifier using the format in the [login contract](contracts/login.md).

## Local setup

For a local preview, generate a verifier for a separate local password. This command prints only the verifier. Copy it into the ignored `web/.dev.vars` alongside `KINO_USERNAME` and `KINO_WORKSPACE_ID`. For a preview upgraded from the starter's original synthetic account, set the workspace key to `local_seedy`.

```sh
python3 -c 'import getpass, hashlib, secrets; salt=secrets.token_bytes(16); value=getpass.getpass("Local password: "); print("pbkdf2-sha256$100000$"+salt.hex()+"$"+hashlib.pbkdf2_hmac("sha256", value.encode(), salt, 100000).hex())'
```

From the repository root:

```sh
cd web
npm run install:ci
npm run build
```

Confirm the build emits `dist/server/index.js` and `dist/server/wrangler.json` with the DB binding. For each **pending** local migration in journal order, enter its committed SQL path at the prompt below. Generate migrations with `npm run db:generate` only when changing the schema.

```sh
printf 'Pending migration path (drizzle/...sql): '
read -r migration_path
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file "$migration_path"
npm run dev
```

Open the local URL printed by the server (normally http://127.0.0.1:5173) and visit `/login`. First authorized access initializes the seed data. Use a fresh local preview database for first-use verification.

## Hackathon task verification

Choose the relevant behavior below, exercise it once using synthetic data, and record the result. The reviewer checks that evidence. Commit and deploy each approved app task to the current Site and confirm success. Skip unit and end-to-end suites unless specifically requested. The release validation sections retain observations from earlier releases.

## Acceptance checks

| Coverage | Procedure and expected result |
|---|---|
| SC-001, FR-001–005 | From fresh state verify the three profiles, accountant identity, synthetic label, Seng Hin and November 2026, with 0 transactions and 0 supporting documents. Time five representative accountant walkthroughs adding a synthetic company and opening its review. Record completion time and assistance. At least four complete independently within two minutes. |
| SC-002, FR-008–010 | In a local D1 fixture seed summaries for primary and meranti in 2026-11 and 2026-12 with unique count pairs (1,2), (3,4), (5,6), (7,8). Set each period directly in the test fixture. Switch companies, rename one and open fresh authorized requests. Check all four pairs and restored period. Also verify missing summary yields (0,0), stale selection falls back to primary, and repeated bootstrap preserves edits. On the hosted Site reopen with the same account in another browser to verify the saved selection. |
| SC-002, FR-012–013 | Exercise page and handler guards with no session, an expired or revoked session and missing configuration. Assert zero data calls and no response containing a profile, count or file. Check the hosted Site from signed-out and non-designated accounts using direct page and API URLs. Setup exposes no file route or public bucket. The first feature serving files must repeat these cases against a real synthetic file. Inspect fixtures and logging for private details and credentials. |
| SC-003, FR-005–007 | Save all four profile fields, verify in a second browser, and try blank names and a malformed email. Test optional blanks, duplicate company names, Cancel, a failed write and retry. Assert inline errors, retained input, absence of false success, and unchanged confirmed data. Unit-test atomic rollback, simultaneous initialization, stale updates and replayed creation IDs. |
| SC-004, FR-003–004, FR-011 | With keyboard only, open picker, search mixed-case substring, try no results, dismiss and verify focus returns. Select a company, open Company setup and save valid details. Verify focus remains visible, checkmark and selected state identify the active company, and both sidebar links identify the current page. |

Unit tests exercise the guard, route adapters, D1 store and React components. The walkthroughs provide timing, visual and hosted access evidence. Record observed outcomes in each implementation task's review. Feature 002 will validate actual transaction, proof, request and sign-off retrieval through its user-facing flows.

## Previous Sites-identity release validation, 2026-12-05

Validated the integrated Initial Setup source at `52b0186` on macOS 26.5.1 with Node 24.3.0, npm 11.4.2, Chrome 158 and local D1. The locked install completed in a clean checkout. All 102 tests passed across 19 files. The Vinext production build, TypeScript check and ESLint passed. Wrangler applied the committed schema migration to a fresh local D1 database.

| Acceptance check | Observed evidence |
|---|---|
| SC-001 | A fresh local browser session showed the three seeded profiles, the signed-in accountant, the synthetic-data label, Seng Hin Trading Sdn Bhd, November 2026 and both counts at zero. The local add-and-review check reached the new company's empty landing. **Timed participant check pending.** No representative accountants were available, so zero participant sessions were run and there are no completion times or assistance observations. The 4-of-5 threshold has yet to be measured. |
| SC-002 | The local D1 verification matrix recovered all four transaction and supporting-document count pairs after switches and a rename, both through the authenticated API and after reloading Month-end review in a separate signed-in Chrome context. November and December respectively returned (1, 2) and (3, 4) for Seng Hin and (5, 6) and (7, 8) for Meranti. An unused period returned (0, 0). D1 tests also verified selection repair, preservation of edits, and rejection of unknown or other-owner targets. Guard tests covered signed-out, wrong-account and missing-configuration paths before storage access. **Hosted account checks pending.** |
| SC-003 | A local Chrome walkthrough saved the company name, contact name, email and phone and recovered all four fields in a separate signed-in browser context. Blank names and a malformed email produced field errors. The browser retained the draft and previous confirmed snapshot after a simulated uncertain response to a committed write. Retry reused the same creation ID and returned HTTP 200 without duplicating the profile. Local tests covered atomic rollback, concurrent initialization, duplicate names and stale edits. |
| SC-004 | A keyboard-only Chrome walkthrough used Tab and Enter to open the picker, found Meranti by mixed-case substring, confirmed the empty-results state and used Escape to return focus to the opener. The walkthrough switched to Meranti, opened Company setup and saved the active profile. Visible focus outlines, the selected checkmark, `aria-pressed` and the current-page indicator on both routes were verified. |

The production route manifest listed the root redirect, `/month-end-review`, `/company-setup`, `GET /api/workspace`, `POST /api/companies`, `PATCH /api/companies/{id}` and `PATCH /api/workspace/selection`. Both signed-out workspace pages redirected to sign-in locally and all four signed-out data operations returned HTTP 401 with private, no-store responses containing only the typed error. Sample unplanned routes returned HTTP 404. The Worker artifact included the `DB` binding and zero R2 buckets. Tracked application code and synthetic fixtures showed no credentials or private client contact data. Local environment files and Wrangler state are ignored.

The [owner-private Site](https://kino-accountant-workspace.foggycoral11.chatgpt.site) deployed successfully from the integrated source. Its D1 admin overview showed all three workspace tables. A signed-out direct `GET /api/workspace` returned HTTP 401 on December 5. Hosted interactive checks for the designated accountant and a different signed-in account remain pending. Hosted verification requires the designated accountant's site-scoped ID, including for returning from a second browser with the same saved selection.

## Public Kino login release, 2026-12-05

The public [Kino login](https://kino-accountant-workspace.foggycoral11.chatgpt.site/login) was verified after deploying the session guard and additive D1 migration. The existing workspace retained its owner key. Production uses the three KINO settings documented above.

The full unit suite passed 119 tests across 22 files. TypeScript, lint and the Worker build passed. A hosted check caught an exception when logout reconstructed a Worker request. Logout now reads the session cookie from the request headers, and the route tests include a streamed POST regression.

Before and after enabling the public audience, hosted HTTP checks confirmed that the login form was reachable, a direct protected page redirected to login, and all four workspace API operations returned 401 without a session. Incorrect credentials failed. Correct credentials opened the workspace, logout succeeded and replay of the revoked cookie returned 401. A fresh Chrome session also verified the complete public sign-in, Month-end review and sign-out flow without a ChatGPT session. The five timed accountant walkthroughs in SC-001 remain outstanding.
