"use client";

import * as Sentry from "@sentry/nextjs";
import Link from "next/link";
import { useEffect } from "react";

// Shown when a page fails to render. The error goes to Sentry (when configured; server errors are also reported by
// instrumentation.ts). "Try again" re-renders the page in place (Next.js `reset`), so a passing hiccup, such as a
// dropped database connection, does not need a full reload.
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);
  return <div className="status-page">
    <h1>Something went wrong</h1>
    <p className="muted">We could not load this page. Please try again later.</p>
    <div className="status-actions">
      <button className="button" type="button" onClick={reset}>Try again</button>
      <Link className="button button-secondary" href="/">Go to the home page</Link>
    </div>
  </div>;
}
