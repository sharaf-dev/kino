import { expect, test } from "@playwright/test";

const assistantURL = "**/api/assistant/run";
const csv = (period, party) => Buffer.from(
  `Date,Description,Reference,Money out,Money in,Balance\n${period}-05,${party},BROWSER-01,42.00,0,958.00\n`,
);

async function snapshot(page) {
  const response = await page.request.get("/api/workspace");
  expect(response.ok()).toBeTruthy();
  return response.json();
}

async function signIn(page) {
  await page.goto("/signin-with-chatgpt?return_to=/");
  await expect(page.getByRole("heading", { name: "Month-end review", exact: true })).toBeVisible();
}

async function select(page, companyId, month = "11", year = "2026") {
  await page.getByLabel("Company", { exact: true }).selectOption(companyId);
  const monthField = page.getByLabel("Month", { exact: true });
  if (await monthField.inputValue() !== month) await monthField.selectOption(month);
  const yearField = page.getByLabel("Year", { exact: true });
  if (await yearField.inputValue() !== year) {
    await yearField.fill(year);
    await yearField.press("Enter");
  }
  await expect.poll(async () => {
    const current = await snapshot(page);
    return [current.company.id, current.period];
  }).toEqual([companyId, `${year}-${month}`]);
}

async function sample(page) {
  const current = await snapshot(page);
  if (current.rows.length) {
    await page.getByRole("button", { name: "Reload sample month" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Load sample" }).click();
  } else {
    await page.getByRole("button", { name: "Try sample month" }).click();
    if (current.docs.length) await page.getByRole("dialog").getByRole("button", { name: "Load sample" }).click();
  }
  await expect(page.getByRole("button", { name: "Needs attention (5)", exact: true })).toBeVisible();
}

function panel(page) {
  return page.getByRole("complementary", { name: "Kino assistant" });
}

async function ask(page, question) {
  await panel(page).getByRole("textbox", { name: "Ask Kino" }).fill(question);
  await panel(page).getByRole("button", { name: "Send question" }).click();
}

test("narrow-screen chat welcomes the accountant, sends by keyboard and answers locally", async ({ page, request }) => {
  expect((await request.get("/api/workspace")).status()).toBe(401);
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  const year = String(2100 + Math.floor(Math.random() * 7000));
  await select(page, "bayu", "02", year);
  await expect(page.getByRole("main").getByText(`Bayu Retail Sdn Bhd · February ${year} · CIMB bank statement`)).toBeVisible();
  const toggle = page.getByRole("button", { name: "Kino assistant", exact: true });
  await toggle.focus();
  await page.keyboard.press("Enter");
  const chat = panel(page);
  const editor = chat.getByRole("textbox", { name: "Ask Kino" });
  const send = chat.getByRole("button", { name: "Send question" });
  const log = chat.getByRole("log");
  const reply = log.getByRole("article").last();
  const singleWaveGreeting = /^Hi! 👋 [^👋]+$/u;
  const submitted = [];
  let releaseGreeting;
  const greetingGate = new Promise((resolve) => { releaseGreeting = resolve; });
  await page.route(assistantURL, async (route) => {
    const { question } = route.request().postDataJSON();
    submitted.push(question);
    if (question === "Hi") await greetingGate;
    await route.continue();
  });
  await expect(editor).toBeFocused();
  await expect(editor).toHaveAccessibleDescription(/Enter to send.*Shift\+Enter for a new line/);
  await expect(chat).toContainText(`Bayu Retail Sdn Bhd · February ${year}`);
  await expect(log).toContainText("Hi! 👋 I’m Kino.");
  await expect(log).toContainText("add a bank statement and supporting documents");
  try {
    await editor.fill("   ");
    await expect(send).toBeDisabled();
    await editor.press("Enter");
    await editor.fill("Hi");
    await editor.press("Shift+Enter");
    await expect(editor).toHaveValue("Hi\n");
    await editor.dispatchEvent("keydown", { key: "Enter", repeat: true });
    await editor.dispatchEvent("keydown", { key: "Enter", isComposing: true });
    await editor.dispatchEvent("keydown", { key: "Enter", keyCode: 229 });
    await editor.dispatchEvent("compositionstart", { data: "Hi" });
    await editor.dispatchEvent("keydown", { key: "Enter" });
    await editor.dispatchEvent("compositionend", { data: "Hi" });
    expect(submitted).toEqual([]);
    await editor.press("Enter");
    await expect.poll(() => submitted).toEqual(["Hi"]);
    await editor.fill("Question while running");
    await expect(send).toBeDisabled();
    await editor.press("Enter");
    await expect(editor).toHaveValue("Question while running");
    expect(submitted).toEqual(["Hi"]);
  } finally {
    releaseGreeting();
  }
  await expect(reply.getByText(singleWaveGreeting)).toBeVisible();
  await expect(reply).toContainText(/bank statement/i);
  await expect(editor).toHaveValue("Question while running");
  await ask(page, "What can you help me with?");
  await expect(log.getByText("What can you help me with?", { exact: true })).toBeVisible();
  await expect(reply.getByText(singleWaveGreeting)).toBeVisible();
  await expect(reply).toContainText(/bank statement/i);
  await expect(reply).toContainText(/flagged|flags/i);
  await expect(reply).toContainText(/client/i);
  await reply.getByRole("button", { name: "What the AI sees" }).click();
  await expect(page.getByRole("dialog")).toContainText("No model request was made.");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await ask(page, "Can you set up a meeting agenda?");
  await expect(reply).toContainText(/can.t plan meetings/i);
  await expect(reply.getByText(singleWaveGreeting)).toBeVisible();
  await expect(reply).toContainText(/bank statement/i);
  expect(submitted).toEqual(["Hi", "What can you help me with?", "Can you set up a meeting agenda?"]);
  await expect(chat.getByRole("button", { name: "Use draft" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeHidden();
  await expect(toggle).toBeFocused();
});

test("sample counts, provider failure/retry, cited follow-up, editable proposal and interrupted response", async ({ page }) => {
  await signIn(page);
  await select(page, "primary");
  const commands = [];
  let reviewed = null;
  let continueStale;
  const staleGate = new Promise((resolve) => { continueStale = resolve; });
  let observed = null;
  await page.route(assistantURL, async (route) => {
    const command = route.request().postDataJSON();
    commands.push(command);
    if (commands.length === 1) {
      await route.fulfill({ status: 503, json: { error: "The assistant provider is temporarily unavailable." } });
      return;
    }
    const current = await snapshot(page);
    const duplicate = current.rows.filter((row) => row.flags.some(([label]) => label === "Possible duplicate"));
    const proof = duplicate.flatMap((row) => row.documents)[0];
    if (command.question === "Wait for the old workspace") {
      await staleGate;
      await route.fulfill({
        json: { ...current, messages: [{ id: "old", role: "assistant", content: "STALE MARKER" }] },
      }).catch(() => {});
      return;
    }
    const proposal = current.rows.filter((row) => row.open)
      .map((row) => ({ id: row.id, text: `Could you provide proof for ${row.party} on ${row.date}?` }));
    const message = {
      id: command.requestId, role: "assistant", mode: command.mode,
      content: command.mode === "review"
        ? "38 transactions, 48 documents and five open rows. Possible duplicate, unsigned voucher, unusually large payment and amount mismatch."
        : "The two Soon Lee payments share one invoice. Ask whether both payments were for separate purchases.",
      transactionIds: duplicate.map((row) => row.id), documentIds: [proof.id],
      privacy: command.mode === "review"
        ? { local: false, turns: [] }
        : { local: false, provider: "NVIDIA NIM", model: "thinkingmachines/inkling-2-small", requests: [] },
    };
    reviewed = { ...current, messages: [...(reviewed?.messages || []), message], proposal };
    await route.fulfill({ json: reviewed });
  });
  await page.route("**/api/workspace", async (route) => {
    const request = route.request();
    if (request.method() !== "POST" || request.postDataJSON().action !== "useDraft") {
      await route.continue();
      return;
    }
    observed = request.postDataJSON();
    await route.fulfill({ json: {
      ...reviewed,
      version: reviewed.version + 1,
      items: Object.fromEntries([...observed.items.map(({ id, text }) => [id, text]), ...observed.removedIds.map((id) => [id, ""])]),
    } });
  });
  await sample(page);
  await expect(page.getByRole("button", { name: /^Transactions 38$/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Supporting documents 48$/ })).toBeVisible();
  await expect(panel(page)).toContainText("temporarily unavailable");
  // A provider failure leaves real bank evidence available in the main review.
  await page.getByRole("button", { name: /Review Soon Lee.*2026-11-17/ }).click();
  await expect(page.getByRole("dialog")).toContainText("Possible duplicate");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await panel(page).getByRole("button", { name: "Retry review" }).click();
  await expect(panel(page).getByRole("log")).toContainText("five open rows");
  await panel(page).getByRole("button", { name: "What the AI sees" }).click();
  await expect(page.getByRole("dialog")).toContainText('"turns"');
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  expect(commands).toHaveLength(2);
  expect(commands[1]).toEqual(commands[0]);
  await ask(page, "What should I ask about those two?");
  await expect(panel(page).getByRole("log")).toContainText("separate purchases");
  const lastReply = panel(page).getByRole("log").getByRole("article").last();
  await lastReply.getByRole("button", { name: /Soon Lee.*2026-11-18/ }).click();
  await expect(page.getByRole("dialog")).toContainText("2026-11-18");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await lastReply.getByRole("button", { name: /Supplier invoice/ }).click();
  await expect(page.getByRole("dialog")).toContainText("Supplier invoice");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  const proposal = panel(page).locator("#assistant-proposal");
  const revised = "Please confirm which purchase this payment covered.";
  await proposal.getByRole("textbox").first().fill(revised);
  await proposal.getByRole("checkbox", { name: "Remove question" }).nth(1).check();
  await proposal.getByRole("button", { name: "Use draft" }).click();
  await expect(page.getByRole("dialog").getByRole("textbox").first()).toHaveValue(revised);
  expect(observed.removedIds).toHaveLength(1);
  expect(observed.items).toContainEqual({ id: reviewed.proposal[0].id, text: revised });
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Kino assistant", exact: true }).click();
  const sent = page.waitForRequest((request) => request.url().endsWith("/api/assistant/run"));
  await ask(page, "Wait for the old workspace");
  await sent;
  await select(page, "meranti", "11");
  continueStale();
  await expect(panel(page)).toContainText("Meranti Services");
  await expect(panel(page)).not.toContainText("STALE MARKER");
  await expect(panel(page)).not.toContainText("separate purchases");
});

test("proof first, authorized original, reconciled CSV replacement confirmation and manual decision", async ({ page }) => {
  await signIn(page);
  const year = String(2100 + Math.floor(Math.random() * 7000));
  const period = `${year}-01`;
  await select(page, "meranti", "01", year);
  const reviews = [];
  await page.route(assistantURL, async (route) => {
    reviews.push(route.request().postDataJSON());
    await route.fulfill({ status: 503, json: { error: "Assistant unavailable for this browser test." } });
  });

  await page.getByRole("button", { name: "Upload files" }).click();
  await page.getByRole("button", { name: "Supporting files / proof" }).click();
  await page.getByLabel("PDF, JPEG or PNG supporting file").setInputFiles({
    name: "synthetic.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n"),
  });
  await page.getByRole("dialog").getByRole("button", { name: "Upload proof" }).click();
  await expect(page.getByText("1 supporting file(s) are waiting")).toBeVisible();
  await expect.poll(() => reviews.length).toBe(1);
  await page.getByRole("button", { name: "Documents", exact: true }).click();
  await expect(page.getByText("Needs attention", { exact: true })).toBeVisible();
  const original = await page.getByRole("link", { name: "Open original" }).getAttribute("href");
  const file = await page.request.get(original);
  expect(file.ok()).toBeTruthy();
  expect(await file.text()).toBe("%PDF-1.4\n%%EOF\n");

  await page.getByRole("button", { name: "Month-end review", exact: true }).click();
  await page.getByRole("button", { name: "Import bank statement" }).click();
  await page.getByLabel("CIMB six-column CSV statement").setInputFiles({
    name: "cimb.csv", mimeType: "text/csv", buffer: csv(period, "Test Supplier"),
  });
  await page.getByRole("dialog").getByRole("button", { name: "Import statement" }).click();
  await expect(page.getByRole("button", { name: /Review Test Supplier/ })).toBeVisible();
  await expect.poll(() => reviews.length).toBe(2);
  await page.getByRole("button", { name: "Close Kino assistant" }).click();
  await page.getByRole("button", { name: "Upload files" }).click();
  await page.getByRole("button", { name: "Bank statement", exact: true }).click();
  await page.getByLabel("CIMB six-column CSV statement").setInputFiles({
    name: "replacement.csv", mimeType: "text/csv", buffer: csv(period, "Corrected Supplier"),
  });
  await page.getByRole("dialog").getByRole("button", { name: "Import statement" }).click();
  await expect(page.getByRole("dialog")).toContainText("clears the existing transaction decisions");
  expect((await snapshot(page)).rows[0].party).toBe("Test Supplier");
  await page.getByRole("button", { name: "Keep current statement" }).click();
  expect((await snapshot(page)).rows[0].party).toBe("Test Supplier");
  await page.getByRole("dialog").getByRole("button", { name: "Import statement" }).click();
  await page.getByRole("button", { name: "Replace statement" }).click();
  await expect(page.getByRole("button", { name: /Review Corrected Supplier/ })).toBeVisible();
  await expect.poll(() => reviews.length).toBe(3);
  await page.getByRole("button", { name: "Close Kino assistant" }).click();
  await page.getByRole("button", { name: /Review Corrected Supplier/ }).click();
  await page.getByLabel("Review note").fill("Confirmed the payment in the synthetic ledger.");
  await page.getByRole("button", { name: "Resolve", exact: true }).click();
  await expect(page.getByRole("button", { name: "Needs attention (0)", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sign off month" }).click();
  await page.getByRole("button", { name: "Confirm sign-off" }).click();
  await expect(page.getByRole("region", { name: "Review progress" })).toContainText("Signed off");
  expect((await snapshot(page)).docs).toHaveLength(1);
});


test("draft merge preserves questions saved by a second signed-in session", async ({ browser, page }) => {
  await signIn(page);
  const year = String(2100 + Math.floor(Math.random() * 7000));
  const period = `${year}-03`;
  await select(page, "meranti", "03", year);
  await page.route(assistantURL, (route) => route.fulfill({ status: 503, json: { error: "Provider disabled for this browser test." } }));
  await page.getByRole("button", { name: "Import bank statement" }).click();
  await page.getByLabel("CIMB six-column CSV statement").setInputFiles({
    name: "concurrent-drafts.csv", mimeType: "text/csv",
    buffer: Buffer.concat([csv(period, "First Supplier"), Buffer.from(`${period}-06,Second Supplier,BROWSER-02,58.00,0,900.00\n`)]),
  });
  await page.getByRole("dialog").getByRole("button", { name: "Import statement" }).click();
  await expect(panel(page)).toContainText("Provider disabled");
  await panel(page).getByRole("button", { name: "Close Kino assistant" }).click();

  const other = await browser.newPage({ baseURL: new URL(page.url()).origin });
  try {
    await signIn(other);
    const initial = await snapshot(other);
    const [first, second] = initial.rows;
    async function saveFromOther(items) {
      const { company, period, revision, selection, version } = await snapshot(other);
      const response = await other.request.post("/api/workspace", {
        headers: { Origin: new URL(other.url()).origin },
        data: { action: "saveDraft", companyId: company.id, period, revision, selection, version, items },
      });
      expect(response.ok()).toBeTruthy();
    }
    await saveFromOther([{ id: first.id, text: "Question one" }, { id: second.id, text: "Question two" }]);
    await page.reload();
    await page.getByRole("button", { name: "Draft client request", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "Client request" });
    await editor.getByRole("textbox", { name: /First Supplier/ }).fill("My question for the first payment.");
    await editor.getByRole("textbox", { name: /Second Supplier/ }).fill("My overlapping question.");
    await saveFromOther([{ id: second.id, text: "Second session updated this question." }]);
    await editor.getByRole("button", { name: "Save draft" }).click();
    await expect(editor).toContainText("Latest saved question: Second session updated this question.");
    await expect(editor.getByRole("button", { name: "Save draft" })).toBeDisabled();
    await expect(editor.getByRole("textbox", { name: /Second Supplier/ })).toHaveValue("My overlapping question.");
    await editor.getByRole("button", { name: "Use saved text for conflicts" }).click();
    await expect(editor.getByRole("textbox", { name: /First Supplier/ })).toHaveValue("My question for the first payment.");
    await expect(editor.getByRole("textbox", { name: /Second Supplier/ })).toHaveValue("Second session updated this question.");
    await editor.getByRole("button", { name: "Save draft" }).click();
    await expect(editor.getByRole("status")).toContainText("Draft saved.");
    expect((await snapshot(other)).items).toEqual({
      [first.id]: "My question for the first payment.",
      [second.id]: "Second session updated this question.",
    });

    await editor.getByRole("textbox", { name: /First Supplier/ }).fill("Unsaved question for the old statement.");
    const current = await snapshot(other);
    const replaced = await other.request.post("/api/workspace/import", {
      headers: { Origin: new URL(other.url()).origin },
      multipart: {
        companyId: current.company.id, period, selection: current.selection, revision: current.revision,
        requestId: crypto.randomUUID(), kind: "statement", confirmed: "true",
        file: { name: "replaced-concurrent.csv", mimeType: "text/csv", buffer: csv(period, "Replacement Supplier") },
      },
    });
    expect(replaced.ok()).toBeTruthy();
    expect((await replaced.json()).rows[0]).toMatchObject({ id: first.id, party: "Replacement Supplier" });
    await editor.getByRole("button", { name: "Save draft" }).click();
    await expect(editor).toBeHidden();
    await page.getByRole("button", { name: "Draft client request", exact: true }).click();
    await expect(editor).toContainText("No questions in the client request.");
    await expect(editor.getByRole("textbox")).toHaveCount(0);
    expect((await snapshot(other)).items).toEqual({});
  } finally {
    await other.close();
  }
});

test("live provider NVIDIA NIM reviews a synthetic CSV, grounds a follow-up and saves an edited draft", async ({ page }) => {
  test.skip(process.env.KINO_LIVE_BROWSER !== "1", "Set KINO_LIVE_BROWSER=1 to exercise the configured NVIDIA NIM provider.");
  const inklingModel = "thinkingmachines/inkling-2-small";
  const expectedModel = process.env.KINO_EXPECTED_MODEL?.trim() || inklingModel;
  const replyTimeout = expectedModel === inklingModel ? 195_000 : 65_000;
  test.setTimeout(2 * replyTimeout + 20_000);
  if (process.env.KINO_LIVE_DIRECT === "1") {
    const origin = new URL(process.env.KINO_BROWSER_URL);
    expect(["127.0.0.1", "localhost", "[::1]"]).toContain(origin.hostname);
    await page.route("**/*", (route) => new URL(route.request().url()).origin === origin.origin
      ? route.continue()
      : route.abort());
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Month-end review", exact: true })).toBeVisible();
  } else await signIn(page);

  const year = String(2100 + Math.floor(Math.random() * 7000));
  const period = `${year}-01`;
  await select(page, "meranti", "01", year);
  await page.getByRole("button", { name: "Import bank statement" }).click();
  await page.getByLabel("CIMB six-column CSV statement").setInputFiles({
    name: "browser-synthetic.csv", mimeType: "text/csv",
    buffer: Buffer.concat([csv(period, "Synthetic Hardware"), Buffer.from(`${period}-06,Demo Supplies,BROWSER-02,58.00,0,900.00\n`)]),
  });
  await page.getByRole("dialog").getByRole("button", { name: "Import statement" }).click();

  const chat = panel(page);
  async function waitForReply(heading, retryLabel) {
    const retry = chat.getByRole("button", { name: retryLabel, exact: true });
    await expect(heading.or(retry)).toBeVisible({ timeout: replyTimeout });
    if (await retry.isVisible()) throw new Error(await chat.getByRole("status").textContent());
  }
  await waitForReply(chat.getByRole("heading", { name: "Month review", exact: true }), "Retry review");
  await expect(chat.getByRole("button", { name: `Synthetic Hardware · ${period}-05` })).toBeVisible();
  await ask(page, "What should I ask the client about the RM 42 payment?");
  const reply = chat.getByRole("log").getByRole("article").last();
  await waitForReply(reply.getByRole("heading", { name: "Kino", exact: true }), "Retry question");
  await expect(reply.getByRole("button", { name: `Synthetic Hardware · ${period}-05` })).toBeVisible();
  const proposal = chat.locator("#assistant-proposal");
  const edited = "Please send the final invoice for the synthetic hardware purchase.";
  await proposal.getByRole("textbox", { name: /Synthetic Hardware/ }).fill(edited);
  await proposal.locator(".assistant-draft-item").filter({ hasText: "Demo Supplies" })
    .getByRole("checkbox", { name: "Remove question" }).check();
  await proposal.getByRole("button", { name: "Use draft" }).click();
  await expect(page.getByRole("dialog").getByRole("textbox")).toHaveValue(edited);
  const saved = await snapshot(page);
  const { provider, model } = saved.messages.at(-1).privacy;
  expect(provider).toBe("NVIDIA NIM");
  expect(model).toBe(expectedModel);
  const editedRow = saved.rows.find((row) => row.party === "Synthetic Hardware");
  const removedRow = saved.rows.find((row) => row.party === "Demo Supplies");
  expect(saved.items).toEqual({ [editedRow.id]: edited, [removedRow.id]: "" });
  expect(saved.activity.filter((entry) => entry.event === "Assistant draft applied")).toHaveLength(1);
  await page.reload();
  await page.getByRole("button", { name: "Draft client request", exact: true }).click();
  const reloaded = page.getByRole("dialog", { name: "Client request" });
  await expect(reloaded.getByRole("textbox", { name: /Synthetic Hardware/ })).toHaveValue(edited);
  await expect(reloaded.getByRole("textbox", { name: /Demo Supplies/ })).toHaveCount(0);
});
