// Sentry in the Edge runtime (middleware), loaded by instrumentation.ts. Without SENTRY_DSN nothing is set up.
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
  });
}
