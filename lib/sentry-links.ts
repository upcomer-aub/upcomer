import { SENTRY_EVENT_TAG } from "@/lib/logger";

// Links from the admin Monitoring page (US-87) to Sentry, where an event's details are: stack trace, request, release,
// how often and since when. Server-only configuration: SENTRY_ORG_SLUG, SENTRY_PROJECT_ID and SENTRY_ENVIRONMENT.
// Without the slug or the project id there are no links, and the page works as before.
//
// URL formats, checked against Sentry's front-end source (getsentry/sentry):
// - Logs: /explore/logs/ with project, environment, statsPeriod and logsQuery
//   (static/app/views/explore/logs/utils.tsx getLogsUrl; LOGS_QUERY_KEY = "logsQuery").
// - Issues: /issues/ with project, environment, statsPeriod and query (the issue list's page filters).
// Both use the organisation's own domain (<org>.sentry.io), which Sentry also uses for EU-hosted organisations.

export type SentryLinkConfig = { baseUrl: string; projectId: string; environment: string };
// The ranges of the Monitoring page; Sentry's statsPeriod takes the same values.
export type SentryRange = "1h" | "24h" | "7d" | "30d";

const ORG_SLUG = /^[a-z0-9][a-z0-9_-]{0,49}$/;
const PROJECT_ID = /^\d{1,20}$/;

export function sentryLinkConfig(env: Record<string, string | undefined> = process.env): SentryLinkConfig | null {
  const org = env.SENTRY_ORG_SLUG?.trim().toLowerCase() ?? "";
  const projectId = env.SENTRY_PROJECT_ID?.trim() ?? "";
  if (!ORG_SLUG.test(org) || !PROJECT_ID.test(projectId)) return null;
  return { baseUrl: `https://${org}.sentry.io`, projectId, environment: env.SENTRY_ENVIRONMENT?.trim() || "development" };
}

// The search that finds one logError event: its tag on issues, its attribute on logs (lib/logger.ts).
export const sentryEventQuery = (event: string) => `${SENTRY_EVENT_TAG}:${event}`;

function link(config: SentryLinkConfig, path: string, range: SentryRange, search: Record<string, string>) {
  const params = new URLSearchParams({ project: config.projectId, environment: config.environment, statsPeriod: range, ...search });
  return `${config.baseUrl}${path}?${params}`;
}

// Issues: only error-level events become Sentry issues. Without an event, the unresolved issues of the range.
export function sentryIssuesUrl(config: SentryLinkConfig, { range, event }: { range: SentryRange; event?: string }) {
  return link(config, "/issues/", range, { query: event ? sentryEventQuery(event) : "is:unresolved" });
}

// Logs: every logError event, at any level, is a Sentry log.
export function sentryLogsUrl(config: SentryLinkConfig, { range, event }: { range: SentryRange; event?: string }) {
  return link(config, "/explore/logs/", range, event ? { logsQuery: sentryEventQuery(event) } : {});
}

// Where an event's details are: its issue for an error, its log lines otherwise.
export const sentryEventUrl = (config: SentryLinkConfig, { range, event, level }: { range: SentryRange; event: string; level: string }) =>
  level === "error" ? sentryIssuesUrl(config, { range, event }) : sentryLogsUrl(config, { range, event });
