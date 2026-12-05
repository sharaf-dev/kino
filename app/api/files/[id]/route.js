import { readFile } from "../../../../backend/workspace.js";
import { withAccountant } from "../../../../backend/http.js";

export const dynamic = "force-dynamic";

export function GET(request, { params }) {
  return withAccountant(request, async (env, userId) => {
    const { id } = await params;
    return readFile(env, userId, id, new URL(request.url).searchParams);
  });
}
