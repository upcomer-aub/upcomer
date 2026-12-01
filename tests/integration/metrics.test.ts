import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { flushMetrics, purgeMetrics } from "@/lib/metrics/flush";
import { checkHealth } from "@/lib/metrics/health";
import { getPerformance } from "@/lib/metrics/report";
import { markActive, metricsState, recordHealth, recordRequest, recordSlowQuery, recordVital, resetMetricsState } from "@/lib/metrics/state";

// Task 4 against a real database: what is recorded is saved once, read back, and deleted when old. Everything this suite
// writes carries its own route, table, page, user or server ID, and is deleted at the end.

const stamp = `it${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const route = `GET /${stamp}`, user = `${stamp}-user`;
const now = Date.now(), previous = now - 60_000;
let instanceId: string;

beforeAll(() => {
  resetMetricsState();
  instanceId = metricsState().instanceId;
});
afterAll(async () => {
  await Promise.all([
    db.metricMinute.deleteMany({ where: { route } }), db.slowQueryMinute.deleteMany({ where: { table: stamp } }),
    db.webVital.deleteMany({ where: { page: `/${stamp}` } }), db.userActivity.deleteMany({ where: { userId: user } }),
    db.healthCheck.deleteMany({ where: { instanceId } }),
  ]);
  await db.$disconnect();
});

describe("saving measurements", () => {
  it("saves one row per route and minute, and the rest with it", async () => {
    for (let ms = 1; ms <= 100; ms++) recordRequest(route, ms, ms > 98, previous);
    recordSlowQuery("SELECT", stamp, 250, previous);
    recordVital({ page: `/${stamp}`, metric: "LCP", value: 1500, createdAt: new Date(previous) });
    recordHealth({ minute: new Date(Math.floor(previous / 60_000) * 60_000), instanceId, ok: true, failed: null, databaseMs: 2 });
    markActive({ id: user, role: "STUDENT" });
    await flushMetrics(now);

    const rows = await db.metricMinute.findMany({ where: { route } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ count: 100, errors: 2, p50: 50, p95: 95, p99: 99, max: 100 });
    expect(rows[0].buckets.reduce((sum, count) => sum + count, 0)).toBe(100);
    expect(await db.slowQueryMinute.findFirst({ where: { table: stamp } })).toMatchObject({ operation: "SELECT", count: 1, maxMs: 250 });
    expect(await db.healthCheck.count({ where: { instanceId, ok: true } })).toBe(1);
  });
  it("saves nothing twice, and moves a student's last visit forward", async () => {
    await flushMetrics(now);
    expect(await db.metricMinute.count({ where: { route } })).toBe(1);
    markActive({ id: user, role: "STUDENT" });
    await flushMetrics(now + 30_000);
    expect(await db.userActivity.findMany({ where: { userId: user } })).toEqual([{ userId: user, lastSeenAt: new Date(now + 30_000) }]);
  });
  it("is read back by the Performance page", async () => {
    const data = await getPerformance("24h", now);
    expect(data.activeUsers).toBeGreaterThanOrEqual(1);
    expect(data.slowQueries.some(item => item.table === stamp)).toBe(true);
    expect(data.vitals.find(item => item.page === `/${stamp}`)?.metrics[0]).toEqual({ metric: "LCP", samples: 1, p75: 1500 });
    expect(data.day).not.toBeNull();
  });
  it("deletes rows older than 30 days, and activity older than one", async () => {
    const old = new Date(now - 31 * 86_400_000);
    await db.metricMinute.create({ data: { minute: old, route, instanceId: "old", count: 1, errors: 0, p50: 1, p95: 1, p99: 1, max: 1, buckets: [] } });
    await db.userActivity.update({ where: { userId: user }, data: { lastSeenAt: new Date(now - 2 * 86_400_000) } });
    await purgeMetrics(now, true);
    expect(await db.metricMinute.findMany({ where: { route }, select: { instanceId: true } })).toEqual([{ instanceId }]);
    expect(await db.userActivity.count({ where: { userId: user } })).toBe(0);
  });
});

describe("the health check", () => {
  it("passes with a working database and storage", async () => {
    expect(await checkHealth()).toMatchObject({ ok: true, failed: null });
  });
});
