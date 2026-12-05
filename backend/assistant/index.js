import { answerQuestion as answerAssistant } from "../../web/src/server/assistant/core/index.js";
import { sampleCompany, samplePeriod } from "../workspace/store.js";

export function answerQuestion(snapshot, command, env, signal) {
  const sampleAvailable = snapshot.company.id === sampleCompany && snapshot.period === samplePeriod &&
    !snapshot.approved && !snapshot.signed;
  return answerAssistant({ ...snapshot, sampleAvailable }, command, env, signal);
}
