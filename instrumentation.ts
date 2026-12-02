import type { Instrumentation } from "next";
import * as Sentry from "@sentry/nextjs";

// Runs once when a server starts. The runtime checks let Next.js leave the Node-only code out of the edge bundle. Each
// runtime loads its Sentry setup (a no-op without a DSN); the Node runtime also starts the measurements (Task 4).
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
    const { startMetrics } = await import("@/lib/metrics/start");
    startMetrics();
  }
  if (process.env.NEXT_RUNTIME === "edge") await import("./sentry.edge.config");
}

// Errors thrown while rendering a page or running a route handler or server action: counted as failed requests by the
// measurements, and sent to Sentry (nothing is sent without a DSN).
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { markRequestError } = await import("@/lib/metrics/requests");
    markRequestError(request.path, request.method);
  }
  await Sentry.captureRequestError(error, request, context);
};
