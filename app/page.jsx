import { env } from "cloudflare:workers";
import { chatGPTSignInPath, chatGPTSignOutPath, getChatGPTUser } from "./chatgpt-auth";
import { accessStatus } from "../backend/http-policy.js";
import Workspace from "../frontend/Workspace.jsx";

export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await getChatGPTUser();
  const status = accessStatus(user, env.KINO_ACCOUNTANT_USER_ID);

  if (status === 200) return <Workspace />;
  return (
    <main>
      <h1>Kino</h1>
      {status === 401 ? (
        <a href={chatGPTSignInPath("/")} target="_top">Sign in with ChatGPT</a>
      ) : (
        <>
          <p>This account does not have access to Kino.</p>
          <a href={chatGPTSignOutPath("/")} target="_top">Sign out</a>
        </>
      )}
    </main>
  );
}
