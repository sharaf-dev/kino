import { runInWorkspace } from "../../../../backend/workspace.js";
import { answerQuestion } from "../../../../backend/assistant/index.js";
import { parseCommand, withAccountant } from "../../../../backend/http.js";

export const dynamic = "force-dynamic";

export function POST(request) {
  return withAccountant(request, async (env, userId) => {
    const command = await parseCommand(request);
    return runInWorkspace(env, userId, command, (snapshot, signal) => {
      return answerQuestion(snapshot, command, env, signal);
    });
  });
}
