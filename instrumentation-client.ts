// Sentry in the browser. Without NEXT_PUBLIC_SENTRY_DSN (baked in at build time) nothing is set up and nothing is sent.
import * as Sentry from "@sentry/nextjs";
import { DATA_COLLECTION, scrubErrorEvent, scrubLog, scrubTransaction, sentryDsn, sentryEnvironment, tracesSampleRate } from "@/lib/sentry-options";

const dsn = sentryDsn("client");
if (dsn) {
  const environment = sentryEnvironment("client");
  Sentry.init({
    dsn,
    environment,
    tracesSampleRate: tracesSampleRate(environment),
    dataCollection: DATA_COLLECTION,
    beforeSend: scrubErrorEvent,
    beforeSendTransaction: scrubTransaction,
    beforeSendLog: scrubLog,
    // Events go to this site first and the server forwards them (serveTunnelIntegration in sentry.server.config.ts):
    // ad-blockers block Sentry's own host, and an admin's or student's error should not be lost to one.
    tunnel: true,
    // No Session Replay: the free plan's quota is small, and recordings could show what students type.
  });
}

// Traces client-side navigations between pages.
export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
