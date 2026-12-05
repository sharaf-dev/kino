import { env } from "cloudflare:workers";
import { redirect } from "next/navigation";
import {
  chatGPTSignInPath,
  getChatGPTUser,
  type ChatGPTUser,
} from "../../../app/chatgpt-auth";

type AccountantAccess =
  | { status: "authorized"; accountant: ChatGPTUser }
  | { status: "sign-in-required" }
  | { status: "setup-required"; userId: string }
  | { status: "access-denied" };

async function getAccountantAccess(): Promise<AccountantAccess> {
  const accountant = await getChatGPTUser();
  if (!accountant) return { status: "sign-in-required" };

  const designatedId = env.ACCOUNTANT_USER_ID;
  if (!designatedId) return { status: "setup-required", userId: accountant.userId };
  if (accountant.userId !== designatedId) {
    return { status: "access-denied" };
  }

  return { status: "authorized", accountant };
}

export async function requireAccountantPage(
  returnTo: string,
): Promise<Exclude<AccountantAccess, { status: "sign-in-required" }>> {
  const access = await getAccountantAccess();
  if (access.status === "sign-in-required") {
    redirect(chatGPTSignInPath(returnTo));
  }

  return access;
}

export async function withAccountantApi(
  handle: (accountant: ChatGPTUser) => Response | Promise<Response>,
): Promise<Response> {
  const access = await getAccountantAccess();
  if (access.status === "authorized") return handle(access.accountant);

  const signInRequired = access.status === "sign-in-required";
  return Response.json(
    { error: { code: signInRequired ? "SIGN_IN_REQUIRED" : "ACCESS_DENIED" } },
    {
      status: signInRequired ? 401 : 403,
      headers: { "Cache-Control": "private, no-store" },
    },
  );
}
