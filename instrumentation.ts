import * as Sentry from "@sentry/nextjs";

// Next.js calls register() once per server runtime at startup; each loads its Sentry setup (a no-op without a DSN).
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") await import("./sentry.server.config");
  if (process.env.NEXT_RUNTIME === "edge") await import("./sentry.edge.config");
}

// Errors thrown while rendering a page or running a route handler or server action. Nothing is sent without a DSN.
export const onRequestError = Sentry.captureRequestError;
