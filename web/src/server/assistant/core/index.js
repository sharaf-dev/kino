import { buildMaskedContext } from "./context.js";
import { chatGreetingPrefix, localGuidance, guidanceFor } from "./guidance.js";
import { AssistantProviderError, nvidiaModel, runAssistant } from "./provider.js";

const turnLimit = 8;
const maximumQuestionLength = 2_000;
const leadingGreeting = /^(?:\u{1F44B}\uFE0F?[\u{1F3FB}-\u{1F3FF}]?[!.,:]?|(?:hi|hey|hello|greetings|good (?:morning|afternoon|evening|day))(?:[ \t]+again)?(?:[ \t]+(?:there|mei)|,[ \t]*mei)?(?:[ \t]*(?:[!.,:\u2013\u2014]+|(?=\u{1F44B}))|\r?\n|$))/iu;

function withChatGreeting(answer) {
  let body = answer.trimStart();
  while (body && leadingGreeting.test(body)) {
    body = body.replace(leadingGreeting, "").trimStart();
  }
  return body ? chatGreetingPrefix + body : chatGreetingPrefix.trimEnd();
}

export async function answerQuestion(snapshot, command, env, signal) {
  const { mode, question } = command;
  if (!["review", "chat"].includes(mode) || (mode === "chat" &&
      (typeof question !== "string" || !question.trim() || question.length > maximumQuestionLength))) {
    throw new AssistantProviderError("invalid_question", 400, "Enter a question of up to 2,000 characters.");
  }
  if (snapshot.company.id !== command.companyId || snapshot.period !== command.period ||
      snapshot.revision !== command.revision || snapshot.selection !== command.selection) {
    throw new AssistantProviderError("stale_workspace", 409, "Refresh this workspace before asking again.");
  }

  const otherCompanies = snapshot.companies
    .filter(company => company.id !== snapshot.company.id)
    .map(company => company.name);
  const { workspace: evidence, mask, display } = buildMaskedContext(snapshot, snapshot.rows, snapshot.company, snapshot.period, otherCompanies, snapshot.privateTerms);
  const workspace = {
    ...evidence,
    approved: snapshot.approved === true,
    signed: snapshot.signed === true,
    sampleAvailable: snapshot.sampleAvailable === true,
    reviewUi: snapshot.reviewUi === true,
    draftAvailable: snapshot.draftAvailable === true,
    canEditDraft: snapshot.canEditDraft === true,
  };
  const allowedIds = new Set([...workspace.rows, ...workspace.docs].map(item => item.id));
  const turns = mode === "chat" ? snapshot.messages
    .filter(message => ["assistant", "user"].includes(message.role))
    .slice(-turnLimit)
    .map(message => {
      const citations = [...(message.transactionIds ?? []), ...(message.documentIds ?? [])]
        .filter(id => allowedIds.has(id));
      const content = mask(String(message.content ?? "").slice(0, 4_000));
      return { role: message.role, content: citations.length ? content + "\nEvidence IDs: " + citations.join(", ") : content };
    }) : [];
  if (mode === "chat") turns.push({ role: "user", content: mask(question) });

  const payload = { workspace, mode, turns };
  const latest = turns.at(-1)?.content ?? "";
  const local = localGuidance(payload) ?? (
    latest.includes("[other company]") || latest.includes("[other month]")
      ? guidanceFor("company", workspace, latest, "local")
      : null
  );
  if (local) {
    return { answer: display(withChatGreeting(local.answer)), transactionIds: [], documentIds: [], draftItems: [], privacy: { local: /** @type {const} */ (true) } };
  }

  const apiKey = env.NVIDIA_API_KEY?.trim();
  if (!apiKey) throw new AssistantProviderError("provider_credentials", 503, "The assistant service configuration needs attention.");
  const { model } = nvidiaModel(env.NVIDIA_MODEL);
  const privacy = { local: /** @type {const} */ (false), provider: "NVIDIA NIM", model, requests: [] };
  const result = await runAssistant(payload, {
    apiKey,
    model,
    signal,
    observe(messages) {
      privacy.requests.push({ messages });
    },
  });
  return {
    answer: display(mode === "chat" ? withChatGreeting(result.answer) : result.answer),
    transactionIds: result.transactionIds,
    documentIds: result.documentIds,
    draftItems: result.draftItems.map(item => ({ id: item.id, text: display(item.text) })),
    privacy,
  };
}
