import { db } from "@/lib/db";
import { MINUTE, minuteOf } from "@/lib/metrics/config";
import { addBuckets, bucketPercentile, emptyBuckets, percentile } from "@/lib/metrics/percentile";
import { VITALS } from "@/lib/metrics/vitals";

// Reads for /admin/performance. The calculations are pure functions, so they are tested without a database.

export const PERFORMANCE_RANGES = { "1h": { minutes: 60, step: 1 }, "24h": { minutes: 24 * 60, step: 15 } } as const;
export type PerformanceRange = keyof typeof PERFORMANCE_RANGES;
export const ACTIVE_MINUTES = 5;
export const TARGETS = { availability: 0.99, pageP95Ms: 500, errorRate: 0.01, slowQueryMs: 200 };
export const VITAL_TARGETS: Record<string, number> = { LCP: 2500, INP: 200, CLS: 0.1 };

export type Row = { minute: Date; route: string; count: number; errors: number; max: number; buckets: number[] };
export type Stats = { count: number; errors: number; max: number; buckets: number[] };
export const emptyStats = (): Stats => ({ count: 0, errors: 0, max: 0, buckets: emptyBuckets() });

// Pages opened directly (GET) or by a link inside the app (NAV); not API routes, files or form submissions.
export const isPage = (route: string) => /^(GET|NAV) \//.test(route) && !/^(GET|NAV) \/(api|files|question-previews)\//.test(route);

export const combine = (a: Stats, b: Stats): Stats => ({
  count: a.count + b.count, errors: a.errors + b.errors, max: Math.max(a.max, b.max), buckets: addBuckets(a.buckets, b.buckets),
});
export const summary = (stats: Stats) => ({
  count: stats.count, errors: stats.errors, errorRate: stats.count ? stats.errors / stats.count : 0, max: stats.max,
  p50: bucketPercentile(stats.buckets, 0.5, stats.max), p95: bucketPercentile(stats.buckets, 0.95, stats.max), p99: bucketPercentile(stats.buckets, 0.99, stats.max),
});

// One point per step, oldest first. A step with no requests has no response time; it is not zero.
export function timeline(rows: Row[], now: number, minutes: number, step: number) {
  const end = minuteOf(now), size = step * MINUTE, start = end - minutes * MINUTE, slots = Math.ceil(minutes / step);
  const pages = Array.from({ length: slots }, emptyStats), all = Array.from({ length: slots }, emptyStats);
  for (const row of rows) {
    const slot = Math.floor((row.minute.getTime() - start) / size);
    if (slot < 0 || slot >= slots) continue;
    all[slot] = combine(all[slot], row);
    if (isPage(row.route)) pages[slot] = combine(pages[slot], row);
  }
  return Array.from({ length: slots }, (_, slot) => {
    const page = summary(pages[slot]), total = summary(all[slot]);
    return {
      time: start + slot * size, p50: page.count ? page.p50 : null, p95: page.count ? page.p95 : null, p99: page.count ? page.p99 : null,
      perMinute: total.count / step, errorPercent: total.count ? total.errorRate * 100 : null,
    };
  });
}

export function byRoute(rows: Row[]) {
  const routes = new Map<string, Stats>();
  for (const row of rows) routes.set(row.route, combine(routes.get(row.route) ?? emptyStats(), row));
  return [...routes].map(([route, stats]) => ({ route, ...summary(stats) })).sort((a, b) => b.p95 - a.p95 || b.count - a.count);
}

// Minutes with a passing check over minutes that should have had one. A minute with no check counts as down. Counting
// starts at the first check ever saved, so the time before this was deployed is not an outage. Null before any check.
export function availability(checks: { minute: Date; ok: boolean }[], first: Date | null, now: number, minutes: number) {
  if (!first) return null;
  const end = minuteOf(now), start = Math.max(end - minutes * MINUTE, minuteOf(first.getTime()));
  const expected = Math.round((end - start) / MINUTE);
  if (expected <= 0) return null;
  const up = new Set(checks.filter(check => check.ok && check.minute.getTime() >= start && check.minute.getTime() < end).map(check => check.minute.getTime()));
  return { value: up.size / expected, up: up.size, expected };
}

export function vitalsByPage(samples: { page: string; metric: string; value: number }[]) {
  const groups = new Map<string, number[]>();
  for (const { page, metric, value } of samples) {
    const key = `${page} ${metric}`, values = groups.get(key);
    if (values) values.push(value);
    else groups.set(key, [value]);
  }
  const pages = [...new Set(samples.map(sample => sample.page))].sort();
  return pages.map(page => ({
    page,
    metrics: VITALS.map(metric => {
      const values = (groups.get(`${page} ${metric}`) ?? []).sort((a, b) => a - b);
      return { metric, samples: values.length, p75: values.length ? percentile(values, 0.75) : null };
    }),
  }));
}

const DAY_MINUTES = 24 * 60;

export async function getPerformance(range: PerformanceRange, now = Date.now()) {
  const { minutes, step } = PERFORMANCE_RANGES[range];
  const since = new Date(minuteOf(now) - minutes * MINUTE), week = new Date(minuteOf(now) - 7 * DAY_MINUTES * MINUTE);
  const [rows, checks, first, activeUsers, queries, vitals] = await Promise.all([
    db.metricMinute.findMany({ where: { minute: { gte: since } }, select: { minute: true, route: true, count: true, errors: true, max: true, buckets: true } }),
    db.healthCheck.findMany({ where: { minute: { gte: week } }, select: { minute: true, ok: true, failed: true } }),
    db.healthCheck.findFirst({ orderBy: { minute: "asc" }, select: { minute: true } }),
    db.userActivity.count({ where: { lastSeenAt: { gte: new Date(now - ACTIVE_MINUTES * MINUTE) } } }),
    db.slowQueryMinute.groupBy({ by: ["operation", "table"], where: { minute: { gte: since } }, _sum: { count: true, totalMs: true }, _max: { maxMs: true } }),
    db.webVital.findMany({ where: { createdAt: { gte: week } }, select: { page: true, metric: true, value: true }, orderBy: { createdAt: "desc" }, take: 20_000 }),
  ]);
  const pages = rows.filter(row => isPage(row.route)).reduce<Stats>(combine, emptyStats());
  const all = rows.reduce<Stats>(combine, emptyStats());
  return {
    activeUsers, pages: summary(pages), all: { ...summary(all), perMinute: all.count / minutes },
    day: availability(checks, first?.minute ?? null, now, DAY_MINUTES), week: availability(checks, first?.minute ?? null, now, 7 * DAY_MINUTES),
    failures: checks.filter(check => !check.ok).slice(-5).reverse(),
    timeline: timeline(rows, now, minutes, step), routes: byRoute(rows).slice(0, 10),
    slowQueries: queries.map(item => ({
      operation: item.operation, table: item.table, count: item._sum.count ?? 0, totalMs: item._sum.totalMs ?? 0, maxMs: item._max.maxMs ?? 0,
    })).sort((a, b) => b.totalMs - a.totalMs).slice(0, 5),
    vitals: vitalsByPage(vitals),
  };
}
