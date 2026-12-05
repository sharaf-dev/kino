import { expect, test } from "@playwright/test";
import { accountant, model, startWorker } from "./worker-harness.mjs";

test("compiled Worker persists an edited November proposal and earlier chat, and serves an original from R2", async ({ page, browser }) => {
  const worker = await startWorker();
  const identity = { "oai-authenticated-user-id": accountant, "oai-authenticated-user-email": "fixture@kino.test" };
  function authorizeRoute(route) {
    if (new URL(route.request().url()).origin !== worker.url.origin) return route.abort();
    return route.continue({ headers: { ...route.request().headers(), ...identity } });
  }
  try {
    await page.route("**/*", authorizeRoute);
    const workspace = new URL("/api/workspace", worker.url);
    expect((await page.request.get(workspace.href)).status()).toBe(401);
    await page.goto(worker.url.href);
    await page.getByRole("button", { name: "Try sample month" }).click();

    const chat = page.getByRole("complementary", { name: "Kino assistant" });
    const log = chat.getByRole("log");
    await expect(log).toContainText("38 transactions, 48 documents, 5 open rows");
    await expect(log).toContainText("Possible duplicate");
    await expect(log).toContainText("Unsigned voucher");
    await expect(log).toContainText("Unusually large");
    await expect(log).toContainText("Amount mismatch");
    await expect(page.getByRole("button", { name: "Needs attention (5)", exact: true })).toBeVisible();

    await chat.getByRole("textbox", { name: "Ask Kino" }).fill("What should I ask about Soon Lee's two RM 1,180 payments?");
    await chat.getByRole("button", { name: "Send question" }).click();
    const reply = log.getByRole("article").last();
    await expect(reply).toContainText("Were these separate purchases?");
    await expect(reply.getByRole("button", { name: /Soon Lee.*2026-11-17/ })).toBeVisible();
    await expect(reply.getByRole("button", { name: /Soon Lee.*2026-11-18/ })).toBeVisible();
    await reply.getByRole("button", { name: /Supplier invoice/ }).click();
    const invoiceDetail = page.getByRole("dialog");
    await expect(invoiceDetail).toContainText("Supplier invoice");
    const invoiceHref = await invoiceDetail.getByRole("link", { name: "Open original" }).getAttribute("href");
    const invoice = new URL(invoiceHref, worker.url);
    const invoiceFile = await page.request.get(invoice.href, { headers: identity });
    expect(invoiceFile.ok()).toBeTruthy();
    expect(invoiceFile.headers()["content-type"]).toMatch(/^application\/pdf\b/);
    expect((await invoiceFile.body()).subarray(0, 5).toString()).toBe("%PDF-");
    expect((await page.request.get(invoice.href)).status()).toBe(401);
    invoice.searchParams.set("period", "2026-10");
    expect((await page.request.get(invoice.href, { headers: identity })).status()).toBe(404);
    await invoiceDetail.getByRole("button", { name: "Close" }).click();
    expect(worker.providerCalls).toHaveLength(4);
    const earlierDuplicateQuestion = worker.providerCalls[1].messages.at(-1).content;

    await chat.getByRole("textbox", { name: "Ask Kino" }).fill("What should I ask for the RM 2,400 Ah Seng Hardware payment?");
    await chat.getByRole("button", { name: "Send question" }).click();
    await expect(reply).toContainText("The quotation records a proposed purchase");
    await expect(reply).toContainText("final invoice or receipt");
    await expect(reply.getByRole("button", { name: /Ah Seng Hardware.*2026-11-22/ })).toBeVisible();
    await reply.getByRole("button", { name: /Quotation.*QT-2400/ }).click();
    await expect(page.getByRole("dialog")).toContainText("A quotation shows a proposed purchase.");
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    expect(worker.providerCalls).toHaveLength(7);
    const earlierQuotationQuestion = worker.providerCalls[4].messages.at(-1).content;
    expect(JSON.stringify(worker.providerCalls)).not.toMatch(/Soon Lee|Ah Seng|Mr Tan/);
    await reply.getByRole("button", { name: "What the AI sees" }).click();
    await expect(page.getByRole("dialog")).toContainText("NVIDIA NIM");
    await expect(page.getByRole("dialog")).toContainText(model);
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();

    const proposal = chat.locator("#assistant-proposal");
    await expect(proposal.getByRole("textbox", { name: /Ah Seng Hardware/ })).toHaveValue(/final invoice or receipt.*RM 2,400/);
    const edited = "Please confirm which purchase was covered by the 17 November payment.";
    await proposal.getByRole("textbox", { name: /Soon Lee.*2026-11-17/ }).fill(edited);
    await proposal.locator(".assistant-draft-item").filter({ hasText: "2026-11-18" }).getByRole("checkbox", { name: "Remove question" }).check();
    await proposal.getByRole("button", { name: "Use draft" }).click();
    const editor = page.getByRole("dialog", { name: "Client request" });
    await expect(editor.getByRole("textbox", { name: /Soon Lee.*2026-11-17/ })).toHaveValue(edited);
    const savedResponse = await page.request.get(workspace.href, { headers: identity });
    expect(savedResponse.ok()).toBeTruthy();
    const saved = await savedResponse.json();
    expect(saved.items).toMatchObject({ t1: edited, t2: "" });
    expect(saved.messages.at(-1).privacy).toEqual({
      local: false, provider: "NVIDIA NIM", model,
      requests: worker.providerCalls.slice(-3).map(({ messages }) => ({ messages })),
    });
    expect(saved.activity.filter((item) => item.event === "Assistant draft applied")).toHaveLength(1);
    await page.reload();
    await page.getByRole("button", { name: "Draft client request", exact: true }).click();
    await expect(editor.getByRole("textbox", { name: /Soon Lee.*2026-11-17/ })).toHaveValue(edited);
    await expect(editor.getByRole("textbox", { name: /Soon Lee.*2026-11-18/ })).toHaveCount(0);
    await editor.getByRole("button", { name: "Close" }).click();

    await page.getByRole("button", { name: "Documents", exact: true }).click();
    await page.getByRole("button", { name: "Upload proof" }).click();
    const original = "%PDF-1.4\n%%EOF\n";
    await page.getByLabel("PDF, JPEG or PNG supporting file").setInputFiles({
      name: "fixture.pdf", mimeType: "application/pdf", buffer: Buffer.from(original),
    });
    await page.getByRole("dialog").getByRole("button", { name: "Upload proof" }).click();
    const uploaded = page.getByRole("row").filter({ hasText: "fixture.pdf" });
    await expect(uploaded).toContainText("Needs attention");
    const href = await uploaded.getByRole("link", { name: "Open original" }).getAttribute("href");
    const proof = new URL(href, worker.url);
    const storedFile = await page.request.get(proof.href, { headers: identity });
    expect(storedFile.ok()).toBeTruthy();
    expect(await storedFile.text()).toBe(original);
    expect((await page.request.get(proof.href)).status()).toBe(401);
    await expect(chat.getByRole("log")).toContainText("38 transactions, 49 documents, 5 open rows");
    await expect(log).not.toContainText("Were these separate purchases?");
    await expect(log).not.toContainText("The quotation records a proposed purchase");
    await expect(chat.getByRole("button", { name: "Review this month", exact: true })).toHaveCount(0);
    const earlier = chat.locator(".assistant-archive");
    await earlier.getByText("Earlier evidence", { exact: true }).click();
    await expect(earlier).toContainText("38 transactions, 48 documents, 5 open rows");
    await expect(earlier).toContainText("Were these separate purchases?");
    await expect(earlier).toContainText("The quotation records a proposed purchase");
    await expect(earlier.getByRole("button", { name: /Soon Lee|Supplier invoice|Quotation|Use draft/ })).toHaveCount(0);
    await earlier.getByRole("button", { name: "What the AI saw then", exact: true }).last().click();
    const oldPreview = page.getByRole("dialog", { name: "What the AI saw then" });
    await expect(oldPreview).toContainText("earlier evidence");
    await expect(oldPreview).toContainText(model);
    await oldPreview.getByRole("button", { name: "Close" }).click();

    await page.reload();
    await page.getByRole("button", { name: "Kino assistant", exact: true }).click();
    await earlier.getByText("Earlier evidence", { exact: true }).click();
    await expect(earlier).toContainText("Were these separate purchases?");
    await page.getByLabel("Company", { exact: true }).selectOption("bayu");
    await expect(chat).toContainText("Bayu Retail");
    await expect(earlier).toHaveCount(0);
    await expect(log).not.toContainText("Were these separate purchases?");
    await page.getByLabel("Company", { exact: true }).selectOption("primary");
    await expect(chat).toContainText("Seng Hin Trading");
    await earlier.getByText("Earlier evidence", { exact: true }).click();
    await expect(earlier).toContainText("Were these separate purchases?");

    const secondSession = await browser.newContext();
    try {
      await secondSession.route("**/*", authorizeRoute);
      const secondPage = await secondSession.newPage();
      await secondPage.goto(worker.url.href);
      await secondPage.getByRole("button", { name: "Kino assistant", exact: true }).click();
      const secondChat = secondPage.getByRole("complementary", { name: "Kino assistant" });
      await expect(secondChat.getByRole("log")).toContainText("38 transactions, 49 documents, 5 open rows");
      const secondArchive = secondChat.locator(".assistant-archive");
      await secondArchive.getByText("Earlier evidence", { exact: true }).click();
      await expect(secondArchive).toContainText("Were these separate purchases?");
      await expect(secondChat.getByRole("log")).not.toContainText("Were these separate purchases?");
    } finally {
      await secondSession.close();
    }

    const newQuestion = "What should I verify for the RM 1,180 payments?";
    const callsBeforeNewQuestion = worker.providerCalls.length;
    await chat.getByRole("textbox", { name: "Ask Kino" }).fill(newQuestion);
    await chat.getByRole("button", { name: "Send question" }).click();
    await expect(reply).toContainText("Were these separate purchases?");
    await expect(reply.getByRole("button", { name: /Soon Lee.*2026-11-17/ })).toBeVisible();
    const newChatMessages = worker.providerCalls.slice(callsBeforeNewQuestion).flatMap(({ messages }) => messages
      .filter((message) => message.role === "user" || message.role === "assistant")
      .map((message) => message.content));
    expect(newChatMessages).toEqual(expect.arrayContaining([expect.stringMatching(/what should i verify/i)]));
    expect(newChatMessages).not.toContain(earlierDuplicateQuestion);
    expect(newChatMessages).not.toContain(earlierQuotationQuestion);

    await chat.getByRole("button", { name: "Close Kino assistant", exact: true }).click();
    await page.getByRole("button", { name: /Review Ah Seng Hardware/ }).click();
    await page.getByLabel("Review note").fill("Verified this payment for the synthetic browser test.");
    await page.getByRole("button", { name: "Resolve", exact: true }).click();
    await expect(page.getByRole("button", { name: "Needs attention (4)", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Kino assistant", exact: true }).click();
    await expect(chat.getByRole("button", { name: "Review this month", exact: true })).toBeVisible();
    await expect(log).not.toContainText(newQuestion);
  } finally {
    await worker.stop();
  }
});
