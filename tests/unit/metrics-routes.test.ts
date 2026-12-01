import { beforeEach, describe, expect, it, vi } from "vitest";

const { checkHealth, sharedHealth } = vi.hoisted(() => ({ checkHealth: vi.fn(), sharedHealth: vi.fn() }));
vi.mock("@/lib/metrics/health", () => ({ checkHealth, sharedHealth }));
vi.mock("@/lib/metrics/routes", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/metrics/routes")>(),
  loadRouteTable: () => ({ fixed: new Set(["/login"]), dynamic: [{ page: "/courses/[courseId]", regex: /^\/courses\/([^/]+?)\/?$/ }] }),
}));
import { NextRequest } from "next/server";
import { GET as health } from "@/app/api/health/route";
import { GET as version } from "@/app/api/version/route";
import { POST as vitals } from "@/app/api/vitals/route";
import { metricsState, resetMetricsState } from "@/lib/metrics/state";
import { resetRateLimits } from "@/lib/rate-limit";

beforeEach(() => {
  resetMetricsState();
  resetRateLimits();
  vi.unstubAllEnvs();
});

describe("/api/health", () => {
  it("says only ok or fail", async () => {
    sharedHealth.mockResolvedValue({ ok: true, failed: null, databaseMs: 3 });
    const passing = await health();
    expect([passing.status, await passing.json()]).toEqual([200, { status: "ok" }]);
    sharedHealth.mockResolvedValue({ ok: false, failed: "database", databaseMs: null });
    const failing = await health();
    expect([failing.status, await failing.json()]).toEqual([503, { status: "fail" }]);
  });
});

describe("/api/version", () => {
  it("says only the commit", async () => {
    vi.stubEnv("RAILWAY_GIT_COMMIT_SHA", "abc123");
    expect(await (await version()).json()).toEqual({ commit: "abc123" });
  });
});

describe("/api/vitals", () => {
  const send = (body: unknown, headers: Record<string, string> = {}) => {
    const text = typeof body === "string" ? body : JSON.stringify(body);
    return vitals(new NextRequest("http://localhost/api/vitals", { method: "POST", body: text, headers: { "content-length": String(text.length), "x-real-ip": "10.0.0.1", ...headers } }));
  };
  const good = { metric: "LCP", value: 1200, path: "/courses/abc" };

  it("stores the template, never the address", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect((await send(good)).status).toBe(204);
    expect(metricsState().vitals).toEqual([{ page: "/courses/[courseId]", metric: "LCP", value: 1200, createdAt: expect.any(Date) }]);
  });
  it.each([
    ["not json", "{"], ["a list", []], ["null", null], ["another metric", { ...good, metric: "TTFB" }], ["text as a value", { ...good, value: "1200" }],
    ["a negative value", { ...good, value: -1 }], ["a huge value", { ...good, value: 1e9 }], ["no path", { metric: "LCP", value: 1 }],
    ["an unknown page", { ...good, path: "/nothing/here" }], ["a full address", { ...good, path: "https://x.test/login" }],
  ])("refuses %s", async (_, body) => {
    vi.stubEnv("NODE_ENV", "production");
    expect((await send(body)).status).toBe(400);
    expect(metricsState().vitals).toEqual([]);
  });
  it("refuses a large body, and one of unknown length", async () => {
    expect((await send({ ...good, extra: "x".repeat(600) })).status).toBe(413);
    expect((await send(good, { "content-length": "" + Number.NaN })).status).toBe(413);
  });
  it("limits each address, trusting the proxy's header over the visitor's", async () => {
    vi.stubEnv("VITALS_RATE_LIMIT_PER_MINUTE", "2");
    await send(good);
    await send(good, { "x-forwarded-for": "1.2.3.4" });
    expect((await send(good, { "x-forwarded-for": "5.6.7.8" })).status).toBe(429);
    expect((await send(good, { "x-real-ip": "10.0.0.2" })).status).toBe(204);
  });
  it("records nothing when metrics are off", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("METRICS", "off");
    expect((await send(good)).status).toBe(204);
    expect(metricsState().vitals).toEqual([]);
  });
});
