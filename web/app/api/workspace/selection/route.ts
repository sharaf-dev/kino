import { selectCompany } from "../../../../src/server/store/select";
import { selectCompanyResponse } from "../../../../src/server/workspace";

export function PATCH(request: Request): Promise<Response> {
  return selectCompanyResponse(request, selectCompany);
}
