# Workspace API and repository contract

All paths are same-origin. The backend obtains the accountant from trusted Sites request context and authorizes before reading, seeding or writing. Serve authenticated responses with `Cache-Control: private, no-store`. Writes require same-origin JSON, with Origin checked against the site's origin. Reject cross-origin writes with 403. Pages and API calls share the same authorization function.

## Shared types

```ts
type ProfileInput = { name: string; contactName: string; email: string | null; phone: string | null }
type Company = ProfileInput & { id: string; version: number }
type Snapshot = {
  accountant: { displayName: string }
  companies: Company[]
  selection: { companyId: string; period: string }
  summary: { transactionCount: number; supportingDocumentCount: number }
}
```

Return every company in directory order. The selected profile, including contact for future requests, is the unique directory entry matching selection.companyId. The summary always belongs to that selection. Return exactly these product fields. The server uses the Sites display name with the starter's identity fallback.

| Method and path | JSON input | Result |
|---|---|---|
| GET /api/workspace | none | 200 Snapshot, bootstrap or repair selection if needed after authorization |
| POST /api/companies | ProfileInput plus id (fresh client-generated UUID for this add) | 201 Snapshot after create and activate. Same ID replay returns 200 current Snapshot, preserving subsequent selections and edits. |
| PATCH /api/companies/{id} | ProfileInput plus version (last read integer) | 200 Snapshot after conditional update. Reject stale writes with 409. |
| PATCH /api/workspace/selection | {"companyId":"meranti"} | 200 Snapshot after switch, preserving the stored period. |

Trim strings. Require nonempty name and contactName (120 characters each maximum). Email accepts a single valid address using the HTML email input syntax (254 characters maximum). Phone accepts up to 40 characters, including spaces and punctuation. Blank optional strings normalize to null. A create ID belongs to one add attempt, including its retries. Reserve seed IDs. Reusing a creation ID never edits an existing record. Fail an out-of-scope or unknown target with 404 after the account check.

**Example add request**

```json
{"id":"7538b9ca-c33c-4b38-a09e-6c2353df85c9","name":" Demo Studio ","contactName":"Jo Lee","email":"","phone":null}
```

The resulting directory includes the following entry. On the initial period, selection becomes `{"companyId":"7538b9ca-c33c-4b38-a09e-6c2353df85c9","period":"2026-11"}` and summary becomes `{"transactionCount":0,"supportingDocumentCount":0}`.

```json
{"id":"7538b9ca-c33c-4b38-a09e-6c2353df85c9","name":"Demo Studio","contactName":"Jo Lee","email":null,"phone":null,"version":1}
```

## Errors and retry

Every API error is JSON shaped like `{"error":{"code":"INVALID_FIELDS","fields":{"email":"Enter one valid email address."}}}`. Only validation errors have a fields map, keyed by request field. UI text may be localized independently of stable codes.

| HTTP | Code | Consumer behavior |
|---|---|---|
| 400 / 415 | BAD_REQUEST / UNSUPPORTED_MEDIA_TYPE | Correct malformed JSON or send application/json. |
| 401 / 403 | SIGN_IN_REQUIRED / ACCESS_DENIED | Start top-level Sites sign-in on 401. Show access denied on 403. Return no workspace data. |
| 404 | COMPANY_NOT_FOUND | Refresh directory and restore valid selection. |
| 422 | INVALID_FIELDS | Mark affected controls and keep the draft. |
| 409 | STALE_PROFILE | Keep draft and offer reload of the latest profile before resubmission. |
| 503 | WORKSPACE_UNAVAILABLE | Show a retry action. For an uncertain write, refresh server state before resubmitting. Reuse the creation ID for an add. |

## Boundaries for implementers

The foundation exports shared types and a server-only WorkspaceStore interface from `src/workspace/contract.ts` (types only for client imports). Methods are async: `read(ownerId)`, `create(ownerId, id, profile)`, `edit(ownerId, id, version, profile)`, `select(ownerId, companyId)`. Each returns the snapshot fields excluding accountant. Create also returns a created boolean for 201/200. The repository reports typed not-found and stale-profile outcomes. The HTTP adapter validates inputs, maps other storage failures to 503, and adds the verified display identity. The browser adapter exposes read/create/edit/select with matching inputs except ownerId, returning Snapshot or the documented error. Components receive the current snapshot and adapter actions from a shared provider. Tests may inject fakes at either boundary.
