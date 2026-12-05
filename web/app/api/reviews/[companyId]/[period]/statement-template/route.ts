import { withReviewApi } from "@/src/server/review/guard";
import { statementTemplate } from "@/src/server/review/statement-parser";

type Context = { params: Promise<{ companyId: string; period: string }> };

export async function GET(request: Request, { params }: Context) {
  return withReviewApi(request, await params, ({ scope }) => new Response(statementTemplate, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="cimb-template-${scope.period}.csv"`,
      "X-Content-Type-Options": "nosniff",
    },
  }));
}
