import { readWorkspace } from "../../../src/server/store/read";
import { readWorkspaceResponse } from "../../../src/server/workspace";

export const dynamic = "force-dynamic";

export function GET(): Promise<Response> {
  return readWorkspaceResponse(readWorkspace);
}
