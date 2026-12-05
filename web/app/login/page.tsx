import type { Metadata } from "next";
import { workspaceReturnTo } from "../../src/workspace/login";
import styles from "./Login.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign in | Kino" };

type LoginParams = { returnTo?: string | string[]; error?: string | string[] };

function signInFeedback(error: LoginParams["error"]): string | undefined {
  switch (error) {
    case "credentials": return "The username or password was incorrect.";
    case "limited": return "Too many sign-in attempts. Try again later.";
    case "unavailable": return "Sign-in is temporarily unavailable. Try again later.";
  }
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<LoginParams> }) {
  const { returnTo, error } = await searchParams;
  const feedback = signInFeedback(error);

  return (
    <main className={styles.screen}>
      <section className={styles.card} aria-labelledby="login-title">
        <div className={styles.brand}><span aria-hidden="true">✳</span> kino.</div>
        <h1 id="login-title">Sign in to Kino</h1>
        {feedback && <p className={styles.error} role="alert">{feedback}</p>}
        <form action="/api/auth/login" method="post" className={styles.form}>
          <input type="hidden" name="returnTo" value={workspaceReturnTo(returnTo)} />
          <label htmlFor="login-username">Username</label>
          <input id="login-username" name="username" autoComplete="username" required />
          <label htmlFor="login-password">Password</label>
          <input id="login-password" name="password" type="password" autoComplete="current-password" required />
          <button type="submit">Sign in</button>
        </form>
      </section>
    </main>
  );
}
