# Kino AI assistant

**Status** NVIDIA free developer endpoint selected for `ai-assistant`. See the [verification guide](quickstart.md) for results.

**Branch** `ai-assistant`

## Outcome

Mei can open Kino from a small smiling chat icon at the bottom right of her accountant workspace. Before she imports anything, she can find out how to use Kino. Once the month has bank rows, she can see which payments need judgment, inspect their evidence, and prepare one editable client request.

The active company, review period, recorded evidence, and accountant access come from [Initial Setup](../001-initial-setup/spec.md) and [Month-End Review](../002-month-end-review/spec.md). The hosted application follows the [Kino constitution](../../.specify/memory/constitution.md).

## User scenarios

### Ask what Kino can do

Kino opens every new reply to Mei with “Hi! 👋”, including follow-ups. The single wave adds warmth before Kino answers directly in professional, plain English. It offers a next step when the evidence supports one. This applies to built-in help, out-of-scope requests and AI answers. Automatic review summaries open with the review findings. Client-facing questions stay neutral and specific. The empty chat welcomes Mei with the same wave.

1. Mei opens the icon with a keyboard, mouse, or touch. The chat opens above the icon, identifies the selected company and month, and accepts a question in an empty workspace. Enter in the chat box submits one question. Shift+Enter inserts a new line. Completing a character using an input method keeps the text in the box. The Send question button is also available. Closing the chat returns focus to the icon.
2. “What can you help me with?” explains how to import a statement, investigate flagged payments, and draft client questions. “Can you set up a meeting agenda?” gets a brief explanation that meeting planning is outside Kino’s scope and a suggestion for a supported task. Both replies work when the model service is unavailable.
3. A question about another company or month directs Mei to the workspace selector. A financial question in an empty month explains which evidence she needs to add. An uploaded proof document can wait for its bank statement.
4. When Mei signs back in, she can resume the conversation for the same company and month. New proof, a review decision or a replacement statement moves previous messages into a readable **Earlier evidence** section. Those messages belong to the original workspace and keep their original privacy previews. New answers and clickable evidence links use current records. Switching back restores that workspace’s conversation.

### Review a month and investigate a payment

1. A confirmed import or sample load starts one review of the resulting workspace revision. Its counts, matches, and flags come from the month-end checker. A newer revision supersedes an in-flight review.
2. A company-level question such as “How much did this company pay out in November?” uses the selected month’s recorded bank rows. A question about a particular payment links to the actual bank lines and supporting documents. A follow-up such as “What should I ask about those two?” retains those references.
3. For a suspected duplicate, Kino explains which proof covers which payment and asks what still needs confirmation. Mei decides whether the payments relate to separate purchases.

### Prepare an editable client request

1. Kino proposes one client request with a question for each relevant open row. Mei can edit and remove questions before choosing **Use draft** to bring them into the existing request editor.
2. Applying a proposal preserves Mei’s edits and removals and records one activity entry. A retry or repeated click adds each item at most once. Approved requests and signed months retain their recorded state.
3. Mei reviews the evidence, approves client communications, and controls sign-off.

## Integration and failure handling

- The hosted application authorizes the designated accountant and resolves the active company, month, and evidence revision on the server. Cloudflare D1 holds the authoritative records. Supporting-file links resolve through the authorized access path to Cloudflare R2.
- Automatic reviews and chat share the assistant endpoint. Its three read-only capabilities summarize the month, list open exceptions, and inspect transaction evidence. Every returned transaction and document reference must belong to the active authorized workspace and be verified before display.
- Route model-backed reviews, questions, and editable requests through NVIDIA’s free developer endpoint with a server-side `NVIDIA_API_KEY`. Use Inkling 2 Small (`thinkingmachines/inkling-2-small`) by default. The optional `NVIDIA_MODEL` setting also accepts the free Nemotron 3.5 Lightning and Super VL endpoints. A rate or access limit must surface in the chat. Keep request contents and credentials out of application logs. The demo uses synthetic records. Mask personal names and account numbers in model-bound chat and evidence. **What the AI sees** shows the masked context and identifies locally answered questions.
- Switching company or period, or changing evidence during a run, discards a stale result. Provider failures leave imports, matching, and manual review available and expose a retry control.

## Acceptance checks

| Check | Expected result |
| --- | --- |
| Open the chat on a phone and a desktop before importing | The floating control remains reachable. Capability questions and unrelated meeting requests receive scoped replies with no evidence links or client draft. |
| Load the November synthetic sample | The review reports 38 transactions, 48 documents, and five open rows. It covers possible duplicate, unsigned voucher, unusually large payment, and amount mismatch. |
| Ask about Soon Lee’s RM 1,180 payments on 17 and 18 November | The answer links both bank lines and the single supplier invoice specified by Month-End Review. Mei decides whether to seek separate proof. |
| Ask what to request for the RM 2,400 Ah Seng Hardware payment | The answer links the quotation, explains that it records a proposed purchase, and offers an editable request for the final invoice or receipt. |
| Add proof, switch workspaces during a run, or retry a failed question | Only the current revision can contribute findings. References, draft items, and activity entries remain scoped and consistent. |
| Verify the hosted integration | Automated checks cover authorization, evidence references, masking, stale responses, draft preservation, and provider failures. A live browser run with synthetic data exercises import, review, follow-up, and draft editing. |
