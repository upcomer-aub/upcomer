import type { Instrumentation } from "next";

// Runs once when a server starts. The runtime checks let Next.js leave the Node-only code out of the edge bundle.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startMetrics } = await import("@/lib/metrics/start");
    startMetrics();
  }
  // Sentry: its own register call goes here.
}

export const onRequestError: Instrumentation.onRequestError = async (_error, request) => {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { markRequestError } = await import("@/lib/metrics/requests");
    markRequestError(request.path, request.method);
  }
  // Sentry: its captureRequestError call goes here.
};
