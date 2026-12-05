import { expect, test } from "@playwright/test";
import { accountant, model, startWorker } from "./worker-harness.mjs";

const live = process.env.KINO_LIVE_REVIEW_ASSISTANT === "1";
const wait = { timeout: live ? 190_000 : 15_000 };

async function signIn(worker, tab) {
  await tab.goto(new URL("/month-end-review", worker.url).href);
  await tab.getByLabel("Username").fill(accountant);
  await tab.getByLabel("Password").fill(worker.password);
  await tab.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(tab.getByRole("button", { name: "Kino assistant", exact: true })).toBeVisible();
}

test("the signed-in review assistant opens current evidence and persists an edited client request", async ({ page, browser }) => {
  const worker = await startWorker({ integrated: true, live });
  const base = new URL("/api/reviews/primary/2026-11", worker.url).href;
  try {
    expect((await page.request.get(base + "/assistant")).status()).toBe(401);
    await signIn(worker, page);
    const launcher = page.getByRole("button", { name: "Kino assistant", exact: true });
    await launcher.focus();
    await launcher.press("Enter");
    const chat = page.getByRole("complementary", { name: "Kino assistant" });
    const input = chat.getByRole("textbox", { name: "Ask Kino" });
    const log = chat.getByRole("log");
    async function ask(question) {
      await input.fill(question);
      await expect(chat.getByRole("button", { name: "Send question" })).toBeEnabled(wait);
      const completed = page.waitForResponse(response => response.url() === base + "/assistant" &&
        response.request().method() === "POST" && response.request().postDataJSON()?.question === question, wait);
      await input.press("Enter");
      const response = await completed;
      const result = await response.json();
      expect(response.status(), result.error?.code).toBe(200);
      await expect(log.getByRole("article").last().getByRole("heading", { name: "Kino", exact: true })).toBeVisible(wait);
      await expect(log.getByRole("article").last().getByRole("paragraph").first()).toContainText(result.messages.at(-1).content);
    }
    await ask("What can you help me with?");
    await expect(log).toContainText("Hi! 👋 I can help");
    await chat.getByRole("button", { name: "Close Kino assistant" }).click();
    await page.getByRole("button", { name: "Try sample month" }).click();
    await expect(log.getByRole("heading", { name: "Month review" })).toBeVisible(wait);
    const review = log.getByRole("article").filter({ has: page.getByRole("heading", { name: "Month review" }) });
    for (const count of [/\b38\b/, /\b48\b/, /\b5\b|five/i]) await expect(review.getByRole("paragraph").first()).toContainText(count);
    for (const warning of [/duplicat|paid twice/i, /mismatch|differen|discrepanc|shortfall/i,
      /unsigned|signature|signed approval/i, /unusually large|large payment|high.value|unusual amount/i]) {
      await expect(review.getByRole("paragraph").first()).toContainText(warning);
    }
    const duplicate = "Why were the two RM 1,180 payments to Soon Lee flagged?";
    await ask(duplicate);
    const reply = log.getByRole("article").last();
    const links = reply.getByRole("button", { name: /Soon Lee.*2026-11-/i });
    await expect(links).toHaveCount(2, wait);
    for (const button of await links.all()) {
      await button.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText("Soon Lee");
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
    }
    const invoice = reply.getByRole("link", { name: /SYN-119\.pdf/i });
    const original = await invoice.getAttribute("href");
    const pdf = await page.request.get(new URL(original, worker.url).href);
    expect(pdf.status()).toBe(200);
    expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
    await ask("What should I request for the RM 2,400 Ah Seng Hardware payment?");
    await expect(reply.getByRole("link", { name: /QT-2400\.pdf/i })).toBeVisible(wait);
    await expect(reply).toContainText(/invoice|receipt/i);
    await reply.getByRole("button", { name: "What the AI sees" }).click();
    const preview = page.getByRole("dialog");
    await expect(preview).toContainText(model);
    await expect(preview).not.toContainText("Ah Seng Hardware");
    await preview.getByRole("button", { name: "Close" }).click();
    const proposalEdit = "Please provide the final purchase invoice for the RM 2,400 payment.";
    await chat.getByRole("textbox", { name: /Question for.*Ah Seng/i }).fill(proposalEdit);
    await chat.getByRole("checkbox", { name: /Include question for.*Kwan/i }).uncheck();
    await chat.getByRole("button", { name: "Use draft" }).click();
    const drawer = page.getByRole("dialog", { name: "Client request" });
    const edited = "Please send the final invoice or receipt for the RM 2,400 hardware purchase.";
    await expect(drawer.getByRole("textbox", { name: /Ah Seng/i })).toHaveValue(proposalEdit);
    await expect(drawer.getByRole("textbox", { name: /Kwan/i })).toHaveCount(0);
    await drawer.getByRole("textbox", { name: /Ah Seng/i }).fill(edited);
    await drawer.getByRole("button", { name: "Save draft" }).click();
    await expect(drawer).toContainText("Draft saved.");
    await expect(drawer).toContainText("Applied assistant questions to the client request.");
    await page.reload();
    await page.getByRole("button", { name: "View client request" }).click();
    await expect(drawer.getByRole("textbox", { name: /Ah Seng/i })).toHaveValue(edited);
    await expect(drawer.getByRole("textbox", { name: /Kwan/i })).toHaveCount(0);
    const next = await browser.newContext();
    try {
      const tab = await next.newPage();
      await signIn(worker, tab);
      await tab.getByRole("button", { name: "Kino assistant", exact: true }).click();
      await expect(tab.getByRole("log")).toContainText(duplicate);
      const other = await tab.request.get(base.replace("/primary/", "/bayu/") + "/assistant");
      expect(other.status()).toBe(200);
      expect((await other.json()).messages).toEqual([]);
    } finally {
      await next.close();
    }
  } finally {
    await worker.stop();
  }
});

test("a synthetic CIMB CSV import starts an automatic review and saves an edited proposal", async ({ page }) => {
  const worker = await startWorker({ integrated: true, live });
  const base = new URL("/api/reviews/primary/2026-11", worker.url).href;
  try {
    await signIn(worker, page);
    await page.getByRole("group", { name: "Review actions" }).getByRole("button", { name: "Upload files", exact: true }).click();
    const response = page.waitForResponse((item) => item.url() === base + "/assistant" &&
      item.request().method() === "POST" && item.request().postDataJSON()?.mode === "review", wait);
    await page.getByLabel("Choose statement", { exact: true }).setInputFiles({
      name: "synthetic-november-cimb.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("Date,Description,Reference,Money out,Money in,Balance\n2026-11-05,Synthetic Hardware,TEST-42,42.00,,958.00\n"),
    });
    const review = await response;
    const result = await review.json();
    expect(review.status(), result.error?.code).toBe(200);
    expect(result.messages.at(-1)).toMatchObject({
      mode: "review", role: "assistant",
      transactionIds: [expect.any(String)],
      draftItems: [{ id: expect.any(String), text: expect.any(String) }],
    });

    const chat = page.getByRole("complementary", { name: "Kino assistant" });
    await expect(chat.getByRole("log").getByRole("heading", { name: "Month review" })).toBeVisible(wait);
    await expect(chat.getByRole("button", { name: "Synthetic Hardware · 2026-11-05", exact: true })).toBeVisible();
    if (!live) expect(worker.providerCalls).toHaveLength(1);
    const edited = "Please send the final invoice for the RM 42 hardware payment.";
    await chat.getByRole("textbox", { name: /Question for Synthetic Hardware/ }).fill(edited);
    await chat.getByRole("button", { name: "Use draft" }).click();
    const drawer = page.getByRole("dialog", { name: "Client request" });
    await expect(drawer.getByRole("textbox", { name: /Synthetic Hardware/ })).toHaveValue(edited);
    await drawer.getByRole("button", { name: "Save draft" }).click();
    await expect(drawer).toContainText("Draft saved.");
    await page.reload();
    await page.getByRole("button", { name: "View client request" }).click();
    await expect(drawer.getByRole("textbox", { name: /Synthetic Hardware/ })).toHaveValue(edited);
  } finally {
    await worker.stop();
  }
});
