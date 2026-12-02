"use client";

import { useEffect, useRef } from "react";
import { PendingSubmitButton } from "@/components/pending-submit-button";
import { logInAction } from "@/lib/auth-actions";

// The login form: a plain POST to logInAction, so it works without JavaScript and keeps its server-action ID. Fix list M10:
// after a failed login the email typed is back in its box. It is kept only in this browser tab (sessionStorage), never in
// the URL, a cookie or the server, and is forgotten as soon as the page is opened without an error.
const KEY = "upcomer-login-email";

export function LoginForm({ next, failed }: { next: string; failed: boolean }) {
  const email = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const input = email.current, form = input?.form;
    if (!input || !form) return;
    const restore = () => {
      const saved = sessionStorage.getItem(KEY);
      if (saved && !input.value) input.value = saved;
    };
    // Without JavaScript the failed login is a new page; with it, React resets the form after sending it.
    if (failed) restore();
    else sessionStorage.removeItem(KEY);
    const afterReset = () => setTimeout(restore);
    form.addEventListener("reset", afterReset);
    return () => form.removeEventListener("reset", afterReset);
  }, [failed]);
  return <form className="card form" action={logInAction} onSubmit={() => sessionStorage.setItem(KEY, email.current?.value ?? "")}>
    {next && <input type="hidden" name="next" value={next} />}
    <label className="field"><span>Email</span><input ref={email} type="email" name="email" autoComplete="email" required /></label>
    <label className="field"><span>Password</span><input type="password" name="password" autoComplete="current-password" required /></label>
    <PendingSubmitButton className="button button-lg" label="Log in" ariaLabel="Log in" pendingLabel="Logging in…" pendingAriaLabel="Logging in" />
  </form>;
}
