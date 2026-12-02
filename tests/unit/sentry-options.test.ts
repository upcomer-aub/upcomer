import { afterEach, describe, expect, it, vi } from "vitest";
import type { ErrorEvent, Log } from "@sentry/nextjs";
import { DATA_COLLECTION, scrubErrorEvent, scrubLog, scrubTransaction, scrubUrl, sentryDsn, sentryEnvironment, tracesSampleRate } from "@/lib/sentry-options";

afterEach(() => vi.unstubAllEnvs());

describe("Sentry settings", () => {
  it("is off without a DSN, and empty values count as none", () => {
    vi.stubEnv("SENTRY_DSN", "");
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "  ");
    expect(sentryDsn("server")).toBeUndefined();
    expect(sentryDsn("client")).toBeUndefined();
  });
  it("uses the server DSN on the server, falling back to the public one; the browser only sees the public one", () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "https://public@example.ingest.sentry.io/1");
    expect(sentryDsn("server")).toBe("https://public@example.ingest.sentry.io/1");
    vi.stubEnv("SENTRY_DSN", "https://server@example.ingest.sentry.io/1");
    expect(sentryDsn("server")).toBe("https://server@example.ingest.sentry.io/1");
    expect(sentryDsn("client")).toBe("https://public@example.ingest.sentry.io/1");
  });
  it("reports as development unless told otherwise", () => {
    vi.stubEnv("SENTRY_ENVIRONMENT", "");
    vi.stubEnv("NEXT_PUBLIC_SENTRY_ENVIRONMENT", "");
    expect(sentryEnvironment("server")).toBe("development");
    vi.stubEnv("SENTRY_ENVIRONMENT", "production");
    expect(sentryEnvironment("server")).toBe("production");
    expect(sentryEnvironment("client")).toBe("development");
  });
  it("traces every request in development and a fifth in production", () => {
    expect(tracesSampleRate("development")).toBe(1);
    expect(tracesSampleRate("production")).toBe(0.2);
  });
  it("switches off everything the SDK would collect that can hold what a user typed", () => {
    expect(DATA_COLLECTION).toMatchObject({
      userInfo: false, cookies: false, httpBodies: [], urlQueryParams: false, databaseQueryData: false, stackFrameVariables: false,
      httpHeaders: { response: false },
    });
  });
});

describe("Sentry scrubbers", () => {
  it("drop query strings and fragments from URLs", () => {
    expect(scrubUrl("https://site/reset-password?token=abc#x")).toBe("https://site/reset-password");
    expect(scrubUrl("/courses/c1/exams?q=my+search")).toBe("/courses/c1/exams");
    expect(scrubUrl("/courses/c1")).toBe("/courses/c1");
  });

  it("keep only the method, a clean URL and harmless headers of a request, and only the user's id", () => {
    const event = {
      request: {
        url: "https://site/login?next=/x", method: "POST", data: "email=a@b.c&password=secret", cookies: { upcomer_session: "t" },
        query_string: "next=/x", headers: { cookie: "upcomer_session=t", authorization: "Bearer t", "user-agent": "UA" },
      },
      user: { id: "user-1", email: "a@b.c", username: "Alice", ip_address: "1.2.3.4" },
    } as unknown as ErrorEvent;
    const scrubbed = scrubErrorEvent(event)!;
    expect(scrubbed.request).toEqual({ url: "https://site/login", method: "POST", headers: { "user-agent": "UA" } });
    expect(scrubbed.user).toEqual({ id: "user-1" });
  });

  it("drop console and input breadcrumbs, and clean the URLs and sensitive data of the rest", () => {
    const event = {
      breadcrumbs: [
        { category: "console", message: "typed text" },
        { category: "ui.input", message: "input" },
        { category: "fetch", data: { url: "/api/x?token=abc", method: "GET", password: "p" } },
        { category: "navigation", data: { from: "/a?q=1", to: "/b?q=2" } },
      ],
    } as unknown as ErrorEvent;
    const crumbs = scrubErrorEvent(event)!.breadcrumbs!;
    expect(crumbs.map(crumb => crumb.category)).toEqual(["fetch", "navigation"]);
    expect(crumbs[0].data).toEqual({ url: "/api/x", method: "GET" });
    expect(crumbs[1].data).toEqual({ from: "/a", to: "/b" });
  });

  it("replace a Prisma error message, which can quote stored values, with its type and code", () => {
    const event = { exception: { values: [
      { type: "PrismaClientKnownRequestError", value: "Unique constraint failed on the fields: (`email`) value 'a@b.c' P2002" },
      { type: "PrismaClientValidationError", value: "Argument name: 'Alice'" },
      { type: "TypeError", value: "x is not a function" },
    ] } } as unknown as ErrorEvent;
    const values = scrubErrorEvent(event)!.exception!.values!;
    expect(values.map(value => value.value)).toEqual(["PrismaClientKnownRequestError P2002", "PrismaClientValidationError", "x is not a function"]);
  });

  it("clean the request and span data of a transaction", () => {
    const transaction = {
      type: "transaction",
      request: { url: "/courses?q=secret" },
      spans: [{ data: { "url.full": "https://site/x?token=1", "http.query": "?token=1", "db.system": "postgresql" } }],
      contexts: { trace: { data: { "url.query": "q=1", "http.route": "/courses" } } },
    } as unknown as Parameters<typeof scrubTransaction>[0];
    const scrubbed = scrubTransaction(transaction)!;
    expect(scrubbed.request).toEqual({ url: "/courses" });
    expect(scrubbed.spans![0].data).toEqual({ "url.full": "https://site/x", "db.system": "postgresql" });
    expect(scrubbed.contexts!.trace!.data).toEqual({ "http.route": "/courses" });
  });

  it("drop sensitive attributes from logs and keep the rest", () => {
    const log = { level: "info", message: "upload_failed", attributes: { courseId: "c1", token: "t", userEmail: "a@b.c", "url.full": "/x?q=1" } } as unknown as Log;
    expect(scrubLog(log)!.attributes).toEqual({ courseId: "c1", "url.full": "/x" });
  });
});
