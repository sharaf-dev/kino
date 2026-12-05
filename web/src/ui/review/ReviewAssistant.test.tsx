import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { AssistantRunInput, AssistantThread } from "../../review/assistant";
import { emptyReviewExample, openReviewExample, pendingReviewExample, type ReviewDraft, type ReviewRow, type ReviewSnapshot } from "../../review/contract";
import { ReviewAssistant } from "./ReviewAssistant";
import { seedAssistantDraft } from "./RequestAction";

const lightRow = {
  id: "line-1", description: "Synthetic Hardware", date: "2026-11-02", amountSen: -42_000, reviewCategory: "missing_proof",
} satisfies Partial<ReviewRow>;

const snapshot: ReviewSnapshot = {
  ...emptyReviewExample,
  companyId: "acme", company: { id: "acme", name: "Synthetic Trading" }, period: "2026-11",
  revision: 2, allowedActions: { ...emptyReviewExample.allowedActions, editDraft: true },
};

afterEach(() => vi.unstubAllGlobals());

test("opens empty chat, keeps earlier evidence separate, and sends once with Enter", async () => {
  const user = userEvent.setup();
  const earlierMessages: AssistantThread["earlierMessages"] = [{
    id: "prior", role: "assistant", mode: "review", content: "An earlier review.",
  }];
  const requests: AssistantRunInput[] = [];
  const thread: AssistantThread = { revision: 2, evidenceKey: "current", messages: [], earlierMessages };
  const fetcher = vi.fn((_path: string, options: RequestInit) => {
    if (!options.body) return Promise.resolve(Response.json(thread));
    const request = JSON.parse(String(options.body)) as AssistantRunInput;
    requests.push(request);
    return Promise.resolve(Response.json({ ...thread, messages: [
      { id: "question", role: "user", mode: "chat", content: request.question },
      { id: "answer", role: "assistant", mode: "chat", content: "Hi! 👋 You can import a bank statement." },
    ] }));
  });
  vi.stubGlobal("fetch", fetcher);

  render(<ReviewAssistant snapshot={snapshot} settled draftBusy={false} onLine={vi.fn()} onDraft={vi.fn()} onRefresh={vi.fn()} />);
  await user.click(screen.getByRole("button", { name: "Kino assistant" }));
  const log = screen.getByRole("log");
  const box = screen.getByRole("textbox", { name: "Ask Kino" });
  expect(box).toHaveFocus();
  expect(within(log).getByText(/Hi! 👋 I’m Kino/)).toBeVisible();
  await user.click(await screen.findByText("Earlier evidence", { exact: true }));
  expect(screen.getByText("An earlier review.")).toBeVisible();
  expect(within(log).queryByText("An earlier review.")).toBeNull();

  await user.click(box);
  await user.type(box, "Hi");
  await user.keyboard("{Shift>}{Enter}{/Shift}");
  expect(box).toHaveValue("Hi\n");
  fireEvent.keyDown(box, { key: "Enter", isComposing: true });
  expect(requests).toEqual([]);
  await user.keyboard("{Enter}");
  await waitFor(() => expect(requests).toHaveLength(1));
  expect(requests[0]).toMatchObject({ mode: "chat", expectedRevision: 2, question: "Hi" });
  expect(await within(log).findByText("Hi! 👋 You can import a bank statement.")).toBeVisible();
});

test("reviews settled evidence once and retries using the same request ID", async () => {
  const requests: AssistantRunInput[] = [];
  const thread: AssistantThread = { revision: 2, evidenceKey: "settled", earlierMessages: [], messages: [] };
  vi.stubGlobal("fetch", vi.fn((_path: string, options: RequestInit) => {
    if (!options.body) return Promise.resolve(Response.json(thread));
    requests.push(JSON.parse(String(options.body)));
    return Promise.resolve(requests.length === 1
      ? Response.json({ error: { message: "Try again in a moment." } }, { status: 429 })
      : Response.json({ ...thread, messages: [{ id: "review", role: "assistant", mode: "review", content: "One open payment." }] }));
  }));
  const props = {
    snapshot: { ...snapshot, statement: openReviewExample.statement, rows: [lightRow as ReviewRow] },
    draftBusy: false, onLine: vi.fn(), onDraft: vi.fn(), onRefresh: vi.fn(),
  };
  const { rerender } = render(<ReviewAssistant {...props} settled={false} />);
  rerender(<ReviewAssistant {...props} settled />);
  const retry = await screen.findByRole("button", { name: "Retry review" });
  expect(requests).toEqual([{ mode: "review", requestId: "review-settled", expectedRevision: 2 }]);
  await userEvent.click(retry);
  expect(await screen.findByText("One open payment.")).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[1]).toEqual(requests[0]);
});

test("shows proof-first next steps with or without a conversation and does not start a review", async () => {
  const user = userEvent.setup();
  let thread: AssistantThread = { revision: 2, evidenceKey: "proof-only", messages: [], earlierMessages: [] };
  const fetcher = vi.fn((_path: string, _options: RequestInit) => Promise.resolve(Response.json(thread)));
  vi.stubGlobal("fetch", fetcher);
  const props = {
    snapshot: { ...snapshot, files: pendingReviewExample.files },
    settled: true, draftBusy: false, onLine: vi.fn(), onDraft: vi.fn(), onRefresh: vi.fn(),
  };
  const { rerender } = render(<ReviewAssistant {...props} />);
  await user.click(screen.getByRole("button", { name: "Kino assistant" }));
  const guidance = "Your supporting files are here. Add the bank statement for this month so I can match them to its transactions.";
  expect(screen.getByText("Hi! 👋 I’m Kino.")).toBeVisible();
  expect(screen.getByText(guidance)).toBeVisible();
  thread = { ...thread, revision: 3, messages: [{ id: "reply", role: "assistant", mode: "chat", content: "Hi! 👋 I can help." }] };
  rerender(<ReviewAssistant {...props} snapshot={{ ...props.snapshot, revision: 3 }} />);
  expect(await screen.findByText("Hi! 👋 I can help.")).toBeVisible();
  expect(screen.getByText(guidance)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Review this month" })).toBeNull();
  expect(fetcher.mock.calls.map(([, options]) => options.method ?? "GET")).toEqual(["GET", "GET"]);
});

test("seeds open lines and appends only explicitly selected missing questions to a saved draft", () => {
  const seen = lightRow as ReviewRow;
  const closed = { ...seen, id: "closed", reviewCategory: null };
  const removedRow = { ...seen, id: "removed" };
  const draft: ReviewDraft = { version: 0, revision: 2, status: "not_sent", items: [] };
  const items = [{ id: seen.id, text: "Please share the supplier invoice." }, { id: "closed", text: "Already closed." }];
  const initial = seedAssistantDraft(draft, [seen, closed], { items, explicitIds: new Set() });
  expect(initial.items).toMatchObject([{ lineId: seen.id, question: items[0].text, party: seen.description }]);
  const edited = { ...initial, version: 1, items: [{ ...initial.items[0], question: "My edited question." }] };
  const proposedAgain = [...items, { id: removedRow.id, text: "A removed question." }];
  const rows = [seen, closed, removedRow];
  expect(seedAssistantDraft(edited, rows, { items: proposedAgain, explicitIds: new Set() })).toBe(edited);
  const reapplied = seedAssistantDraft(edited, rows, { items: proposedAgain, explicitIds: new Set([seen.id, removedRow.id]) });
  expect(reapplied.items.map(({ lineId, question }) => [lineId, question]))
    .toEqual([[seen.id, "My edited question."], [removedRow.id, "A removed question."]]);
});

test("preserves open proposal edits and removals when a later reply changes its suggestions", async () => {
  const user = userEvent.setup();
  const other = { ...lightRow, id: "line-2", description: "Demo Supplies" } as ReviewRow;
  const thread: AssistantThread = {
    revision: 2, evidenceKey: "settled", earlierMessages: [], messages: [
      { id: "review", mode: "review", role: "assistant", content: "Review complete.", draftItems: [
        { id: lightRow.id, text: "Ask for proof." }, { id: other.id, text: "Ask about supplies." },
      ] },
    ],
  };
  let activeThread = thread;
  vi.stubGlobal("fetch", vi.fn((_path: string, options: RequestInit) => Promise.resolve(Response.json(!options.body
    ? activeThread : { ...activeThread, messages: [...activeThread.messages, {
      id: "reply", role: "assistant", mode: "chat", content: "I found both payments.", draftItems: [
        { id: lightRow.id, text: "Updated hardware suggestion." }, { id: other.id, text: "Updated supplies suggestion." },
      ],
    }] }))));
  const onDraft = vi.fn();
  const props = {
    snapshot: { ...snapshot, rows: [lightRow as ReviewRow, other] },
    draftBusy: false, settled: true, onLine: vi.fn(), onDraft, onRefresh: vi.fn(),
  };
  const { rerender } = render(<ReviewAssistant {...props} />);
  await user.click(screen.getByRole("button", { name: "Kino assistant" }));
  const question = await screen.findByRole("textbox", { name: /Question for Synthetic Hardware/ });
  await user.clear(question);
  await user.type(question, "My edited question.");
  const supplies = screen.getByRole("checkbox", { name: /Include question for Demo Supplies/ });
  await user.click(supplies);
  await user.type(screen.getByRole("textbox", { name: "Ask Kino" }), "What about both payments?{Enter}");
  expect(await screen.findByText("I found both payments.")).toBeVisible();
  expect(question).toHaveValue("My edited question.");
  expect(supplies).not.toBeChecked();
  await user.click(screen.getByRole("button", { name: "Use draft" }));
  expect(onDraft).toHaveBeenLastCalledWith({ items: [{ id: lightRow.id, text: "My edited question." }], explicitIds: new Set() });

  activeThread = { ...thread, revision: 3 };
  rerender(<ReviewAssistant {...props} snapshot={{ ...props.snapshot, draftAvailable: true, revision: 3 }} />);
  expect(await screen.findByRole("checkbox", { name: /Include question for Synthetic Hardware/ })).not.toBeChecked();
  const savedSupplies = screen.getByRole("checkbox", { name: /Include question for Demo Supplies/ });
  expect(savedSupplies).not.toBeChecked();
  await user.click(savedSupplies);
  await user.click(screen.getByRole("button", { name: "Use draft" }));
  expect(onDraft).toHaveBeenLastCalledWith({ items: [{ id: other.id, text: "Ask about supplies." }], explicitIds: new Set([other.id]) });
});
