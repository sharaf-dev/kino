# Validate Initial Setup

Run these checks after implementation. Commands assume the portable Sites Vinext starter in `web/`, Node 22.13 or later, npm, and the committed lockfile and migrations. Use the starter-supported Node release recorded by the foundation task. Configure `ACCOUNTANT_USER_ID=local_seedy` in the ignored local `web/.dev.vars`. Hosted validation requires a private Site configured with the actual designated account's site-scoped ID.

## Local setup

From the repository root:

```sh
cd web
npm run install:ci
npm test
npm run build
```

Confirm the build emits `dist/server/index.js` and `dist/server/wrangler.json` with the DB binding. For each **pending** local migration in journal order, enter its committed SQL path at the prompt below. Generate migrations with `npm run db:generate` only when changing the schema.

```sh
printf 'Pending migration path (drizzle/...sql): '
read -r migration_path
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file "$migration_path"
npm run dev
```

Open the local URL printed by the server (normally http://127.0.0.1:5173) and visit `/signin-with-chatgpt?return_to=/`. First authorized access initializes the seed data. Use a fresh local preview database for first-use verification.

## Acceptance checks

| Coverage | Procedure and expected result |
|---|---|
| SC-001, FR-001–005 | From fresh state verify the three profiles, accountant identity, synthetic label, Seng Hin and November 2026, with 0 transactions and 0 supporting documents. Time five representative accountant walkthroughs adding a synthetic company and opening its review. Record completion time and assistance. At least four complete independently within two minutes. |
| SC-002, FR-008–010 | In a repository unit test seed summaries for primary and meranti in 2026-11 and 2026-12 with unique count pairs (1,2), (3,4), (5,6), (7,8). Set each period directly in the test fixture. Switch companies, rename one and open fresh authorized requests. Check all four pairs and restored period. Also verify missing summary yields (0,0), stale selection falls back to primary, and repeated bootstrap preserves edits. On the hosted Site reopen with the same account in another browser to verify the saved selection. |
| SC-002, FR-012–013 | Unit-test page and handler guards with no identity, wrong ID and missing configuration. Assert zero data calls and no response containing a profile, count or file. Check the hosted Site from signed-out and non-designated accounts using direct page and API URLs. Setup exposes no file route or public bucket. The first feature serving files must repeat these cases against a real synthetic file. Inspect fixtures and logging for private details and credentials. |
| SC-003, FR-005–007 | Save all four profile fields, verify in a second browser, and try blank names and a malformed email. Test optional blanks, duplicate company names, Cancel, a failed write and retry. Assert inline errors, retained input, absence of false success, and unchanged confirmed data. Unit-test atomic rollback, simultaneous initialization, stale updates and replayed creation IDs. |
| SC-004, FR-003–004, FR-011 | With keyboard only, open picker, search mixed-case substring, try no results, dismiss and verify focus returns. Select a company, open Company setup and save valid details. Verify focus remains visible, checkmark and selected state identify the active company, and both sidebar links identify the current page. |

Unit tests exercise the guard, route adapters, D1 store and React components. The walkthroughs provide timing, visual and hosted access evidence. Record observed outcomes in each implementation task's review. Feature 002 will validate actual transaction, proof, request and sign-off retrieval through its user-facing flows.
