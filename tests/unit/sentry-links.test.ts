import { describe, expect, it } from "vitest";
import { sentryEventQuery, sentryEventUrl, sentryIssuesUrl, sentryLinkConfig, sentryLogsUrl } from "@/lib/sentry-links";

const config = sentryLinkConfig({ SENTRY_ORG_SLUG: "upcomer", SENTRY_PROJECT_ID: "4508123", SENTRY_ENVIRONMENT: "production" })!;
const query = (url: string) => Object.fromEntries(new URL(url).searchParams);

describe("Sentry link configuration", () => {
  it("needs both the organisation slug and the numeric project id", () => {
    expect(sentryLinkConfig({})).toBeNull();
    expect(sentryLinkConfig({ SENTRY_ORG_SLUG: "upcomer" })).toBeNull();
    expect(sentryLinkConfig({ SENTRY_PROJECT_ID: "4508123" })).toBeNull();
    expect(sentryLinkConfig({ SENTRY_ORG_SLUG: "upcomer", SENTRY_PROJECT_ID: "upcomer-web" })).toBeNull();
  });
  it("refuses a slug that could change the host", () => {
    expect(sentryLinkConfig({ SENTRY_ORG_SLUG: "evil.com/x", SENTRY_PROJECT_ID: "1" })).toBeNull();
    expect(sentryLinkConfig({ SENTRY_ORG_SLUG: "a@b", SENTRY_PROJECT_ID: "1" })).toBeNull();
  });
  it("uses the organisation's sentry.io domain and the environment, development by default", () => {
    expect(config).toEqual({ baseUrl: "https://upcomer.sentry.io", projectId: "4508123", environment: "production" });
    expect(sentryLinkConfig({ SENTRY_ORG_SLUG: " Upcomer ", SENTRY_PROJECT_ID: "7" })!.environment).toBe("development");
  });
});

describe("Sentry links", () => {
  it("open the unresolved issues of a range", () => {
    const url = sentryIssuesUrl(config, { range: "7d" });
    expect(url.startsWith("https://upcomer.sentry.io/issues/?")).toBe(true);
    expect(query(url)).toEqual({ project: "4508123", environment: "production", statsPeriod: "7d", query: "is:unresolved" });
  });
  it("open the issue of one event by its tag", () => {
    expect(query(sentryIssuesUrl(config, { range: "24h", event: "upload_failed" }))).toMatchObject({ query: "log_event:upload_failed", statsPeriod: "24h" });
  });
  it("open the logs of a range, or of one event by its attribute", () => {
    const all = sentryLogsUrl(config, { range: "1h" });
    expect(all.startsWith("https://upcomer.sentry.io/explore/logs/?")).toBe(true);
    expect(query(all)).toEqual({ project: "4508123", environment: "production", statsPeriod: "1h" });
    expect(query(sentryLogsUrl(config, { range: "30d", event: "login_failed" }))).toMatchObject({ logsQuery: "log_event:login_failed", statsPeriod: "30d" });
  });
  it("send an error event to its issue and any other event to its logs", () => {
    expect(sentryEventUrl(config, { range: "24h", event: "upload_failed", level: "error" })).toContain("/issues/?");
    expect(sentryEventUrl(config, { range: "24h", event: "login_failed", level: "warn" })).toContain("/explore/logs/?");
    expect(sentryEventQuery("x")).toBe("log_event:x");
  });
});
