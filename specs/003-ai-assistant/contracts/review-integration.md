# Assistant on the month-end review screen

The deployed web application owns sign-in, companies, periods, evidence, decisions and drafts. Mei can ask a question before import, inspect cited bank rows and original files after a review, then take a suggested request into the existing editor and save it. The browser discards responses for an obsolete view.

Use GET and POST at `/api/reviews/{companyId}/{period}/assistant` with the main review guard. GET and a successful POST return the same JSON shape: `{revision:number,evidenceKey:string,messages:AssistantMessage[],earlierMessages:AssistantMessage[]}`. A message has `id,role,mode,content` and optional `transactionIds:string[],documentIds:string[],draftItems:{id:string,text:string}[],privacy`. The IDs on the wire are actual scoped bank line IDs and file version IDs. Historical messages have no actions or citations. POST accepts `{mode:"chat"|"review",requestId:string,expectedRevision:number,question?:string}` and returns a safe review-style error envelope on failure.

T16 adapts the server's current review snapshot, document versions and allocations to the existing masked Inkling provider. One implementation serves both entry points. Export `answerReviewAssistant(db,scope,review,messages,input,env,signal?)` from `web/src/server/assistant/evidence.ts`, returning `{answer,transactionIds,documentIds,draftItems,privacy}` with validated real IDs. Only masked aliases, RM and checker results reach inference.

T17 owns the scoped route, chat database migration, run and transcript handling, and shared TypeScript response types in `web/src/review/assistant.ts`. Use a stable evidence key across draft-only changes, archive earlier evidence, and reject stale/incomplete work. Replays and concurrent runs cannot duplicate messages. No client-supplied evidence or history is authoritative.

T18 connects the floating chat to the review page, existing line and original-file viewers, and existing versioned request editor. Keep the welcome, keyboard behavior, friendly tone, privacy preview, retry and earlier evidence. Auto-review newly available settled evidence once. Use draft preserves prior edits and removals, then lets Mei save in the normal drawer.

Acceptance uses the November sample on the web application. Verify five open rows across 38 bank transactions, both RM 1,180 lines and their shared invoice, the RM 2,400 quotation, a saved edited draft after reload, privacy, and isolation across workspaces. Hosted deployment is a separate action.
