import { changeWorkspace, readWorkspace } from "../../../backend/workspace.js";
import { parseCommand, withAccountant } from "../../../backend/http.js";

export const dynamic = "force-dynamic";

export function GET(request) {
  return withAccountant(request, readWorkspace);
}

export function POST(request) {
  return withAccountant(request, async (env, userId) => {
    return changeWorkspace(env, userId, await parseCommand(request));
  });
}
