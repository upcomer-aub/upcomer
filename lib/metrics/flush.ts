import { db } from "@/lib/db";
import { logError } from "@/lib/logger";
import { MINUTE, minuteOf, RETENTION_DAYS } from "@/lib/metrics/config";
import { checkHealth } from "@/lib/metrics/health";
import { bucketPercentile, percentile } from "@/lib/metrics/percentile";
import { MAX_VALUES, metricsState, recordHealth, type RouteMinute } from "@/lib/metrics/state";

// Saves what lib/metrics/state.ts holds, once a minute, on a timer that no request waits for. A failed save is kept in
// memory and tried again the next minute, up to the bounds in state.ts.

const DAY = 24 * 60 * MINUTE;
const PURGE_EVERY_MS = 60 * MINUTE;
const round = (ms: number) => Math.round(ms * 10) / 10;

export function routeRow(minute: number, route: string, instanceId: string, entry: RouteMinute) {
  const sorted = entry.values.slice().sort((a, b) => a - b);
  // Exact while every value was kept; from the histogram in a minute busier than that.
  const at = (fraction: number) => round(entry.count <= MAX_VALUES ? percentile(sorted, fraction) : bucketPercentile(entry.buckets, fraction, entry.max));
  return {
    minute: new Date(minute), route, instanceId, count: entry.count, errors: entry.errors,
    p50: at(0.5), p95: at(0.95), p99: at(0.99), max: round(entry.max), buckets: entry.buckets,
  };
}

// Only minutes that are over: the current one is still being filled.
export async function flushMetrics(now = Date.now()) {
  const state = metricsState();
  const current = minuteOf(now);
  for (const [minute, entries] of [...state.routes]) {
    if (minute >= current) continue;
    await db.metricMinute.createMany({ data: [...entries].map(([route, entry]) => routeRow(minute, route, state.instanceId, entry)), skipDuplicates: true });
    state.routes.delete(minute);
  }
  for (const [minute, entries] of [...state.queries]) {
    if (minute >= current) continue;
    await db.slowQueryMinute.createMany({ data: [...entries.values()].map(entry => ({ ...entry, minute: new Date(minute), instanceId: state.instanceId })), skipDuplicates: true });
    state.queries.delete(minute);
  }
  if (state.health.length) {
    const saved = new Set(state.health);
    await db.healthCheck.createMany({ data: [...saved], skipDuplicates: true });
    state.health = state.health.filter(sample => !saved.has(sample));
  }
  if (state.vitals.length) {
    const saved = state.vitals.slice();
    await db.webVital.createMany({ data: saved });
    state.vitals = state.vitals.slice(saved.length);
  }
  if (state.active.size) {
    const ids = [...state.active];
    const lastSeenAt = new Date(now);
    await db.$transaction([
      db.userActivity.deleteMany({ where: { userId: { in: ids } } }),
      db.userActivity.createMany({ data: ids.map(userId => ({ userId, lastSeenAt })), skipDuplicates: true }),
    ]);
    for (const id of ids) state.active.delete(id);
  }
}

let lastPurge = 0;
export async function purgeMetrics(now = Date.now(), force = false) {
  if (!force && now - lastPurge < PURGE_EVERY_MS) return;
  lastPurge = now;
  const old = new Date(now - RETENTION_DAYS * DAY);
  await db.metricMinute.deleteMany({ where: { minute: { lt: old } } });
  await db.slowQueryMinute.deleteMany({ where: { minute: { lt: old } } });
  await db.healthCheck.deleteMany({ where: { minute: { lt: old } } });
  await db.webVital.deleteMany({ where: { createdAt: { lt: old } } });
  await db.userActivity.deleteMany({ where: { lastSeenAt: { lt: new Date(now - DAY) } } });
}

// One log line when a problem starts, not one a minute while it lasts.
let healthy = true, saving = true, flushing = false;

export async function runMinute(now = Date.now()) {
  const health = await checkHealth();
  recordHealth({ minute: new Date(minuteOf(now)), instanceId: metricsState().instanceId, ...health });
  if (!health.ok && healthy) logError("health_check_failed", { reason: health.failed ?? undefined });
  healthy = health.ok;
  // With the database down the save could only fail; everything stays in memory.
  if (health.failed === "database" || flushing) return;
  flushing = true;
  try {
    await flushMetrics(now);
    await purgeMetrics(now);
    saving = true;
  } catch (error) {
    if (saving) logError("metrics_save_failed", { errorType: error instanceof Error ? error.name : "Unknown" });
    saving = false;
  } finally {
    flushing = false;
  }
}
