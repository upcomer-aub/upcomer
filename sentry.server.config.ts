// Sentry on the Node.js server, loaded by instrumentation.ts. Without SENTRY_DSN nothing is set up and nothing is sent.
import * as Sentry from "@sentry/nextjs";
import { DATA_COLLECTION, scrubErrorEvent, scrubLog, scrubTransaction, sentryDsn, sentryEnvironment, tracesSampleRate } from "@/lib/sentry-options";

const dsn = sentryDsn("server");
if (dsn) {
  const environment = sentryEnvironment("server");
  Sentry.init({
    dsn,
    environment,
    tracesSampleRate: tracesSampleRate(environment),
    dataCollection: DATA_COLLECTION,
    beforeSend: scrubErrorEvent,
    beforeSendTransaction: scrubTransaction,
    beforeSendLog: scrubLog,
    // Forwards the browser's events (sent to this site with `tunnel: true`, so ad-blockers don't drop them) to Sentry.
    // Only envelopes for this project's DSN are forwarded.
    integrations: [Sentry.serveTunnelIntegration()],
  });
}
