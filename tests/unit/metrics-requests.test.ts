import { EventEmitter } from "node:events";
import type { IncomingMessage, ServerResponse } from "node:http";
import { beforeEach, describe, expect, it } from "vitest";
import { createRequestTimer, kindOf, labelOf } from "@/lib/metrics/requests";
import { routeTable, templateOf } from "@/lib/metrics/routes";
import { metricsState, resetMetricsState } from "@/lib/metrics/state";

const table = routeTable({
  staticRoutes: [{ page: "/" }, { page: "/login" }],
  dynamicRoutes: [{ page: "/courses/[courseId]", regex: "^/courses/([^/]+?)(?:/)?$" }, { page: "/profile/[...path]", regex: "^/profile/(.+?)(?:/)?$" }],
});

const message = (url: string, { method = "GET", headers = {}, status = 200 } = {}) => {
  const response = Object.assign(new EventEmitter(), { statusCode: status });
  return { request: { url, method, headers } as unknown as IncomingMessage, response: response as unknown as ServerResponse, emitter: response };
};
const recorded = () => [...metricsState().routes.values()].flatMap(entries => [...entries]).map(([route, entry]) => ({ route, count: entry.count, errors: entry.errors }));

beforeEach(() => { resetMetricsState(); });

describe("route templates", () => {
  it.each([
    ["/", "/"], ["/login", "/login"], ["/login/", "/login"], ["/courses/abc", "/courses/[courseId]"],
    ["/profile/a/b", "/profile/[...path]"], ["/wp-admin.php", "(other)"], ["/courses/a/b/c", "(other)"],
  ])("%s is %s", (pathname, template) => expect(templateOf(pathname, table)).toBe(template));
  it("has no routes without a manifest", () => expect(templateOf("/login", routeTable({}))).toBe("(other)"));
});

describe("request kinds", () => {
  it("separates pages, navigations, prefetches and submits", () => {
    expect(kindOf("GET", {})).toBe("GET");
    expect(kindOf("HEAD", {})).toBe("GET");
    expect(kindOf("GET", { rsc: "1" })).toBe("NAV");
    expect(kindOf("GET", { rsc: "1", "next-router-prefetch": "1" })).toBe("PREFETCH");
    expect(kindOf("POST", {})).toBe("POST");
  });
  it("never uses an unknown method as a name", () => expect(labelOf({ kind: "MKCOL", pathname: "/login" }, table)).toBe("OTHER /login"));
});

describe("timing requests", () => {
  it("records the template and never the address or the query", () => {
    const timer = createRequestTimer(() => table), sent = message("/courses/abc?q=my+secret");
    timer.start(sent);
    timer.finish(sent);
    expect(recorded()).toEqual([{ route: "GET /courses/[courseId]", count: 1, errors: 0 }]);
    expect(JSON.stringify([...metricsState().routes.values()].map(entries => [...entries]))).not.toContain("secret");
  });
  it("counts a 5xx as an error, and a 404 not", () => {
    const timer = createRequestTimer(() => table);
    for (const status of [200, 404, 500, 503]) {
      const sent = message("/login", { status });
      timer.start(sent);
      timer.finish(sent);
    }
    expect(recorded()).toEqual([{ route: "GET /login", count: 4, errors: 2 }]);
  });
  it("counts a page that threw after its 200 once, and only that request", () => {
    const timer = createRequestTimer(() => table), first = message("/login"), second = message("/login");
    timer.start(first);
    timer.start(second);
    timer.error("/login?next=%2F", "GET");
    timer.finish(first);
    timer.finish(second);
    timer.error("/login", "GET");
    expect(recorded()).toEqual([{ route: "GET /login", count: 2, errors: 1 }]);
  });
  it("leaves build files and unfinished requests out", () => {
    const timer = createRequestTimer(() => table), file = message("/_next/static/a.js"), aborted = message("/login");
    timer.start(file);
    timer.finish(file);
    timer.start(aborted);
    aborted.emitter.emit("close");
    timer.error("/login", "GET");
    expect(recorded()).toEqual([]);
  });
});
