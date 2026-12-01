import { minuteOf } from "@/lib/metrics/config";
import { bucketOf, emptyBuckets } from "@/lib/metrics/percentile";

// What this server process has measured and not saved yet. Everything here is memory only, so recording never waits for
// the database; lib/metrics/flush.ts saves it once a minute. Next.js bundles instrumentation.ts and the routes separately,
// so the state lives on globalThis: otherwise each bundle would have its own copy.

export type RouteMinute = { count: number; errors: number; max: number; buckets: number[]; values: number[] };
export type QueryMinute = { operation: string; table: string; count: number; totalMs: number; maxMs: number };
export type VitalSample = { page: string; metric: string; value: number; createdAt: Date };
export type HealthSample = { minute: Date; instanceId: string; ok: boolean; failed: string | null; databaseMs: number | null };

type State = {
  instanceId: string;
  routes: Map<number, Map<string, RouteMinute>>;
  queries: Map<number, Map<string, QueryMinute>>;
  active: Set<string>;
  vitals: VitalSample[];
  health: HealthSample[];
};

// Bounds, so a long database outage or a flood can never grow the memory without limit.
export const MAX_VALUES = 5000;
export const MAX_MINUTES = 15;
export const MAX_NAMES = 300;
export const MAX_ACTIVE = 20_000;
export const MAX_VITALS = 1000;
export const MAX_HEALTH = 120;

const shared = globalThis as unknown as { upcomerMetrics?: State };
const fresh = (): State => ({
  instanceId: crypto.randomUUID().slice(0, 8), routes: new Map(), queries: new Map(), active: new Set(), vitals: [], health: [],
});
export const metricsState = () => (shared.upcomerMetrics ??= fresh());
// For tests.
export function resetMetricsState() {
  shared.upcomerMetrics = fresh();
}

function forMinute<T>(minutes: Map<number, Map<string, T>>, now: number) {
  const minute = minuteOf(now);
  let entries = minutes.get(minute);
  if (!entries) {
    entries = new Map();
    minutes.set(minute, entries);
    if (minutes.size > MAX_MINUTES) minutes.delete(minutes.keys().next().value!);
  }
  return entries;
}

export function recordRequest(route: string, ms: number, failed: boolean, now = Date.now()) {
  const entries = forMinute(metricsState().routes, now);
  let entry = entries.get(route);
  if (!entry) {
    if (entries.size >= MAX_NAMES) return;
    entry = { count: 0, errors: 0, max: 0, buckets: emptyBuckets(), values: [] };
    entries.set(route, entry);
  }
  entry.count++;
  if (failed) entry.errors++;
  entry.max = Math.max(entry.max, ms);
  entry.buckets[bucketOf(ms)]++;
  if (entry.values.length < MAX_VALUES) entry.values.push(ms);
}

export function recordSlowQuery(operation: string, table: string, ms: number, now = Date.now()) {
  const entries = forMinute(metricsState().queries, now);
  const key = `${operation} ${table}`;
  let entry = entries.get(key);
  if (!entry) {
    if (entries.size >= MAX_NAMES) return;
    entry = { operation, table, count: 0, totalMs: 0, maxMs: 0 };
    entries.set(key, entry);
  }
  entry.count++;
  entry.totalMs += ms;
  entry.maxMs = Math.max(entry.maxMs, ms);
}

// Students only: an admin watching the Performance page is not a user of the app. Only the ID is kept.
export function markActive(user: { id: string; role: string }) {
  if (user.role !== "STUDENT") return;
  const { active } = metricsState();
  if (active.size < MAX_ACTIVE) active.add(user.id);
}

export function recordVital(sample: VitalSample) {
  const { vitals } = metricsState();
  if (vitals.length < MAX_VITALS) vitals.push(sample);
}

export function recordHealth(sample: HealthSample) {
  const { health } = metricsState();
  health.push(sample);
  if (health.length > MAX_HEALTH) health.shift();
}
