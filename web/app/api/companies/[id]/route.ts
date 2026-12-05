import { editCompany } from "../../../../src/server/store/profiles";
import { editCompanyResponse } from "../../../../src/server/workspace";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return editCompanyResponse(request, id, editCompany);
}
