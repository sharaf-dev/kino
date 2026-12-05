import { createCompany } from "../../../src/server/store/profiles";
import { createCompanyResponse } from "../../../src/server/workspace";

export function POST(request: Request): Promise<Response> {
  return createCompanyResponse(request, createCompany);
}
