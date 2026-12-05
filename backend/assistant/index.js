import { buildMaskedContext } from "./context.js";
import { localGuidance, guidanceFor } from "./guidance.js";
import { AssistantProviderError, runAssistant } from "./provider.js";

const turnLimit = 8;
const maximumQuestionLength = 2_000;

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
  const { workspace, mask, display } = buildMaskedContext(snapshot, snapshot.rows, snapshot.company, snapshot.period, otherCompanies);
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
    return { answer: display(local.answer), transactionIds: [], documentIds: [], draftItems: [], privacy: { local: true } };
  }

  const apiKey = env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new AssistantProviderError("provider_credentials", 503, "The assistant service configuration needs attention.");
  const privacy = { local: false, routingTurns: [], turns: [], toolOutputs: [] };
  const result = await runAssistant(payload, {
    apiKey,
    model: env.OPENAI_MODEL?.trim() || "gpt-5-mini",
    signal,
    observe(input, routing) {
      if (routing) {
        privacy.routingTurns = input;
        return;
      }
      privacy.turns = input.filter(item => item.role === "user" || item.role === "assistant" && !item.type);
      privacy.toolOutputs = input.filter(item => item.type === "function_call_output");
    },
  });
  return {
    answer: display(result.answer),
    transactionIds: result.transactionIds,
    documentIds: result.documentIds,
    draftItems: result.draftItems.map(item => ({ id: item.id, text: display(item.text) })),
    privacy,
  };
}
