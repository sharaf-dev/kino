import { z } from "zod";
import { isSameOrigin } from "../../auth/response";
import { getD1Binding } from "@/db";
import { withAccountantApi } from "@/src/server/access/accountant";
import { reviewError, reviewJson } from "@/src/server/review/guard";
import { selectReviewPeriod } from "@/src/server/review/snapshot";

const selection = z.object({
  companyId: z.string().min(1),
  period: z.string().length(7).regex(/^(?!0000)[0-9]{4}-(?:0[1-9]|1[0-2])$/),
}).strict();

export function PUT(request: Request): Promise<Response> {
  return withAccountantApi(async (accountant) => {
    if (!isSameOrigin(request)) return reviewError({ code: "ACCESS_DENIED", message: "Requests must come from this site." });
    if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return reviewError({ code: "UNSUPPORTED_MEDIA_TYPE", message: "Send the selection as JSON." });
    }

    const body = await request.json().catch(() => null);
    const input = selection.safeParse(body);
    if (!input.success) return reviewError({ code: "BAD_REQUEST", message: "Choose a company and a valid review month." });

    try {
      const snapshot = await selectReviewPeriod(getD1Binding(), { ownerId: accountant.userId, ...input.data });
      if (!snapshot) return reviewError({ code: "SELECTION_CHANGED", message: "The selected company changed. Refresh and try again." });
      return reviewJson({ accountant: { displayName: accountant.displayName }, ...snapshot });
    } catch {
      return reviewError({ code: "SERVICE_UNAVAILABLE", message: "Review storage is temporarily unavailable. Try again.", retry: true });
    }
  });
}
