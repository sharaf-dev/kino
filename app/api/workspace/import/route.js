import { importFile } from "../../../../backend/workspace.js";
import { withAccountant } from "../../../../backend/http.js";

export const dynamic = "force-dynamic";

export function POST(request) {
  return withAccountant(request, async (env, userId) => {
    const formData = await request.formData().catch(() => null);
    if (!formData) throw Object.assign(new Error("Send a multipart file upload."), { status: 400 });
    return importFile(env, userId, formData);
  });
}
