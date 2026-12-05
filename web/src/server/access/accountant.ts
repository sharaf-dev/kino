import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { loginPath } from "../../workspace/login";
import { getSession, SESSION_COOKIE_NAME, type KinoSession } from "../session";

async function getAccountant() {
  const cookieJar = await cookies();
  return getSession(cookieJar.get(SESSION_COOKIE_NAME)?.value);
}

export async function requireAccountantPage(returnTo: string): Promise<KinoSession> {
  const accountant = await getAccountant();
  if (!accountant) redirect(loginPath(returnTo));
  return accountant;
}

export async function withAccountantApi(
  handle: (accountant: KinoSession) => Response | Promise<Response>,
): Promise<Response> {
  const accountant = await getAccountant();
  if (accountant) return handle(accountant);

  return Response.json(
    { error: { code: "SIGN_IN_REQUIRED" } },
    { status: 401, headers: { "Cache-Control": "private, no-store" } },
  );
}
