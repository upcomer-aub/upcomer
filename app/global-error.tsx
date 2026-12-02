"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import "./globals.css";

// Shown when the root layout itself fails, so it brings its own <html> and <body>. The error goes to Sentry (when
// configured); the student sees a plain message and can try again.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);
  return <html lang="en"><body><main className="container"><div className="status-page">
    <h1>Something went wrong</h1>
    <p className="muted">We could not load this page. Please try again later.</p>
    <p><button className="button" type="button" onClick={reset}>Try again</button></p>
  </div></main></body></html>;
}
