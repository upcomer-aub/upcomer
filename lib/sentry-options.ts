import type { ErrorEvent, init, Log } from "@sentry/nextjs";

type InitOptions = NonNullable<Parameters<typeof init>[0]>;
type DataCollection = NonNullable<InitOptions["dataCollection"]>;
type TransactionEvent = Parameters<NonNullable<InitOptions["beforeSendTransaction"]>>[0];

// Shared Sentry settings for the browser, Node and Edge runtimes (instrumentation-client.ts, sentry.server.config.ts,
// sentry.edge.config.ts). Only types are imported, so this module runs anywhere and is unit-tested on its own.
//
// Privacy (CLAUDE.md: never log user-typed text, names or emails): nothing a user typed may reach Sentry. The SDK's
// own collection is switched off below, and every event, transaction and log passes through a scrubber as a second
// line of defence. Only the user's id is ever attached.

export type SentryRuntime = "client" | "server";

// No DSN means Sentry is fully off: no client is created, so nothing is sent (CI, tests, teammates' machines).
export function sentryDsn(runtime: SentryRuntime): string | undefined {
  const dsn = runtime === "client" ? process.env.NEXT_PUBLIC_SENTRY_DSN : process.env.SENTRY_DSN ?? process.env.NEXT_PUBLIC_SENTRY_DSN;
  return dsn?.trim() || undefined;
}

// Laptops report as "development", the live site as "production", so local test errors never look like outages.
export function sentryEnvironment(runtime: SentryRuntime): string {
  const value = runtime === "client" ? process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT : process.env.SENTRY_ENVIRONMENT ?? process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT;
  return value?.trim() || "development";
}

// Every request traced while developing; a fifth of them on the live site, to stay within the free plan.
export const tracesSampleRate = (environment: string) => (environment === "production" ? 0.2 : 1);

// What the SDK may collect by itself. Its defaults collect bodies, cookies, headers, query strings, database values and
// local variables; all of those can hold what a user typed (passwords, search words, answers), so all are off.
export const DATA_COLLECTION: DataCollection = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: { allow: ["user-agent", "content-type", "accept", "x-forwarded-proto"] }, response: false },
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
};

// The same keys logger.ts drops from log context.
const SENSITIVE_KEY = /pass(word)?|token|secret|cookie|e-?mail|authorization|api[-_]?key|session/i;

// A URL without its query string and fragment: queries carry search words, reset tokens and filter text.
export function scrubUrl(url: string): string {
  const cut = url.search(/[?#]/);
  return cut === -1 ? url : url.slice(0, cut);
}

// Prisma's messages can quote the values of a query (what a user typed). Keep the error type and code only.
function scrubExceptionValue(type: string | undefined, value: string | undefined): string | undefined {
  if (!value || !type?.startsWith("PrismaClient")) return value;
  const code = /\bP\d{4}\b/.exec(value)?.[0];
  return code ? `${type} ${code}` : type;
}

function scrubRecord(record: Record<string, unknown> | undefined) {
  if (!record) return record;
  for (const key of Object.keys(record)) {
    if (SENSITIVE_KEY.test(key)) delete record[key];
    else if (/(^|\.)query$|query_string/i.test(key)) delete record[key];
    else if (typeof record[key] === "string" && /(^|\.)(url|full|from|to)$|^url\./i.test(key)) record[key] = scrubUrl(record[key] as string);
  }
  return record;
}

type ScrubbableEvent = ErrorEvent | TransactionEvent;

function scrubCommon<T extends ScrubbableEvent>(event: T): T {
  if (event.request) {
    const { url, method, headers } = event.request;
    event.request = {
      ...(url && { url: scrubUrl(url) }),
      ...(method && { method }),
      ...(headers && { headers: Object.fromEntries(Object.entries(headers).filter(([key]) => ["user-agent", "content-type", "accept"].includes(key.toLowerCase()))) }),
    };
  }
  // Only the id: never an email, name, username or IP address.
  if (event.user) event.user = event.user.id === undefined ? {} : { id: event.user.id };
  if (event.breadcrumbs) {
    // Console lines and form input can echo what a user typed; the logs bridge already sends the sanitised log lines.
    event.breadcrumbs = event.breadcrumbs
      .filter(crumb => crumb.category !== "console" && crumb.category !== "ui.input")
      .map(crumb => ({ ...crumb, ...(crumb.data && { data: scrubRecord({ ...crumb.data }) }) }));
  }
  if (event.extra) scrubRecord(event.extra as Record<string, unknown>);
  return event;
}

export function scrubErrorEvent(event: ErrorEvent): ErrorEvent | null {
  scrubCommon(event);
  for (const exception of event.exception?.values ?? []) exception.value = scrubExceptionValue(exception.type, exception.value);
  return event;
}

export function scrubTransaction(event: TransactionEvent): TransactionEvent | null {
  scrubCommon(event);
  for (const span of event.spans ?? []) scrubRecord(span.data as Record<string, unknown> | undefined);
  scrubRecord(event.contexts?.trace?.data as Record<string, unknown> | undefined);
  return event;
}

export function scrubLog(log: Log): Log | null {
  if (log.attributes) scrubRecord(log.attributes as Record<string, unknown>);
  return log;
}
