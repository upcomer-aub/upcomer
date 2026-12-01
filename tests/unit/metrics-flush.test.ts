import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { db, logError } = vi.hoisted(() => {
  const table = () => ({ createMany: vi.fn(), deleteMany: vi.fn() });
  return {
    db: { metricMinute: table(), slowQueryMinute: table(), healthCheck: table(), webVital: table(), userActivity: table(), $queryRaw: vi.fn(), $transaction: vi.fn() },
    logError: vi.fn(),
  };
});
vi.mock("@/lib/db", () => ({ db }));
vi.mock("@/lib/logger", () => ({ logError }));

const now = Date.UTC(2026, 11, 1, 12, 5, 3);
const last = Date.UTC(2026, 11, 1, 12, 4, 10);
let flush: typeof import("@/lib/metrics/flush");
let state: typeof import("@/lib/metrics/state");

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv("FILE_STORAGE_ROOT", ".");
  flush = await import("@/lib/metrics/flush");
  state = await import("@/lib/metrics/state");
  state.resetMetricsState();
  for (const table of [db.metricMinute, db.slowQueryMinute, db.healthCheck, db.webVital, db.userActivity]) {
    table.createMany.mockReset().mockResolvedValue({ count: 1 });
    table.deleteMany.mockReset().mockResolvedValue({ count: 0 });
  }
  db.$queryRaw.mockReset().mockResolvedValue([]);
  db.$transaction.mockReset().mockResolvedValue([]);
  logError.mockReset();
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("a minute's row", () => {
  it("has exact percentiles while every value is kept", () => {
    for (let ms = 1; ms <= 100; ms++) state.recordRequest("GET /", ms, ms === 100, last);
    const entry = state.metricsState().routes.get(Date.UTC(2026, 11, 1, 12, 4))!.get("GET /")!;
    expect(flush.routeRow(0, "GET /", "a", entry)).toMatchObject({ count: 100, errors: 1, p50: 50, p95: 95, p99: 99, max: 100 });
  });
  it("uses the histogram in a busier minute", () => {
    for (let index = 0; index <= state.MAX_VALUES; index++) state.recordRequest("GET /", 42, false, last);
    const entry = state.metricsState().routes.get(Date.UTC(2026, 11, 1, 12, 4))!.get("GET /")!;
    expect(flush.routeRow(0, "GET /", "a", entry).p95).toBe(42);
  });
});

describe("saving", () => {
  it("saves minutes that are over and keeps the current one", async () => {
    state.recordRequest("GET /", 10, false, last);
    state.recordRequest("GET /", 10, false, now);
    await flush.flushMetrics(now);
    expect(db.metricMinute.createMany).toHaveBeenCalledTimes(1);
    expect(db.metricMinute.createMany.mock.calls[0][0].data[0]).toMatchObject({ minute: new Date("2026-12-01T12:04:00Z"), route: "GET /", count: 1 });
    expect(state.metricsState().routes.size).toBe(1);
  });
  it("keeps a minute whose save failed and saves it the next time", async () => {
    state.recordRequest("GET /", 10, false, last);
    db.metricMinute.createMany.mockRejectedValueOnce(new Error("down"));
    await flush.runMinute(now);
    expect(logError).toHaveBeenCalledWith("metrics_save_failed", { errorType: "Error" });
    expect(state.metricsState().routes.size).toBe(1);
    await flush.runMinute(now + 60_000);
    expect(state.metricsState().routes.size).toBe(0);
    expect(logError).toHaveBeenCalledTimes(1);
  });
  it("saves each active student once", async () => {
    state.markActive({ id: "s1", role: "STUDENT" });
    await flush.flushMetrics(now);
    expect(db.userActivity.createMany).toHaveBeenCalledWith({ data: [{ userId: "s1", lastSeenAt: new Date(now) }], skipDuplicates: true });
    expect(state.metricsState().active.size).toBe(0);
  });
});

describe("the minute job", () => {
  it("records a passing check", async () => {
    await flush.runMinute(now);
    expect(db.healthCheck.createMany.mock.calls[0][0].data[0]).toMatchObject({ minute: new Date("2026-12-01T12:05:00Z"), ok: true, failed: null });
  });
  it("saves nothing while the database is down, logs once, and saves the failed check afterwards", async () => {
    db.$queryRaw.mockRejectedValue(new Error("down"));
    await flush.runMinute(now);
    await flush.runMinute(now + 60_000);
    expect(db.healthCheck.createMany).not.toHaveBeenCalled();
    expect(logError.mock.calls).toEqual([["health_check_failed", { reason: "database" }]]);
    db.$queryRaw.mockResolvedValue([]);
    await flush.runMinute(now + 120_000);
    expect(db.healthCheck.createMany.mock.calls[0][0].data.map((row: { ok: boolean }) => row.ok)).toEqual([false, false, true]);
  });
  it("reports storage that cannot be reached", async () => {
    vi.stubEnv("FILE_STORAGE_ROOT", "no-such-folder-for-this-test");
    await flush.runMinute(now);
    expect(db.healthCheck.createMany.mock.calls[0][0].data[0]).toMatchObject({ ok: false, failed: "storage" });
  });
});

describe("retention", () => {
  it("deletes after 30 days, activity after one, at most once an hour", async () => {
    await flush.purgeMetrics(now);
    await flush.purgeMetrics(now + 60_000);
    expect(db.metricMinute.deleteMany).toHaveBeenCalledTimes(1);
    expect(db.metricMinute.deleteMany).toHaveBeenCalledWith({ where: { minute: { lt: new Date(now - 30 * 86_400_000) } } });
    expect(db.userActivity.deleteMany).toHaveBeenCalledWith({ where: { lastSeenAt: { lt: new Date(now - 86_400_000) } } });
  });
});
