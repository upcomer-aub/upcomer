import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));
import { linePath, niceMax } from "@/components/performance-chart";
import { bucketOf, emptyBuckets } from "@/lib/metrics/percentile";
import { availability, byRoute, isPage, timeline, vitalsByPage, type Row } from "@/lib/metrics/report";
import { breakingPoint } from "@/lib/metrics/results";

const now = Date.UTC(2026, 11, 1, 12, 0, 30);
const minutesAgo = (minutes: number) => new Date(Date.UTC(2026, 11, 1, 12, 0) - minutes * 60_000);
const row = (ago: number, route: string, values: number[], errors = 0): Row => {
  const buckets = emptyBuckets();
  for (const ms of values) buckets[bucketOf(ms)]++;
  return { minute: minutesAgo(ago), route, count: values.length, errors, max: Math.max(...values), buckets };
};

describe("availability", () => {
  const checks = (minutes: number[], ok = true) => minutes.map(ago => ({ minute: minutesAgo(ago), ok }));
  it("counts a missing minute as down", () => {
    expect(availability(checks([1, 2, 4]), minutesAgo(4), now, 60)).toEqual({ value: 0.75, up: 3, expected: 4 });
  });
  it("counts a failed check as down, unless another server passed that minute", () => {
    expect(availability([...checks([1, 2]), ...checks([3], false)], minutesAgo(3), now, 60)!.value).toBeCloseTo(2 / 3);
    expect(availability([...checks([1]), ...checks([1], false)], minutesAgo(1), now, 60)!.value).toBe(1);
  });
  it("leaves out the current minute and the time before the first check", () => {
    expect(availability(checks([0, 1]), minutesAgo(1), now, 60)).toEqual({ value: 1, up: 1, expected: 1 });
    expect(availability(checks([0]), minutesAgo(0), now, 60)).toBeNull();
    expect(availability([], null, now, 60)).toBeNull();
  });
  it("uses only the asked range", () => {
    expect(availability(checks([1, 2, 3, 50]), minutesAgo(100), now, 3)).toEqual({ value: 1, up: 3, expected: 3 });
  });
});

describe("timeline", () => {
  it("has a gap, not zero, where nothing was requested", () => {
    const points = timeline([row(1, "GET /", [100, 100])], now, 3, 1);
    expect(points.map(point => point.p95)).toEqual([null, null, 100]);
    expect(points.map(point => point.perMinute)).toEqual([0, 0, 2]);
    expect(points.map(point => point.errorPercent)).toEqual([null, null, 0]);
  });
  it("merges minutes and routes of a step, and counts forms as requests but not as pages", () => {
    const [point] = timeline([row(1, "GET /", [10]), row(2, "NAV /login", [400]), row(1, "POST /login", [3000, 3000], 2)], now, 15, 15);
    expect(point.p99).toBe(400);
    expect(point.perMinute).toBeCloseTo(4 / 15);
    expect(point.errorPercent).toBe(50);
  });
  it("ignores rows outside the range", () => {
    expect(timeline([row(0, "GET /", [10]), row(9, "GET /", [10])], now, 3, 1).every(point => point.p50 === null)).toBe(true);
  });
});

describe("routes", () => {
  it.each([
    ["GET /", true], ["NAV /courses/[courseId]", true], ["POST /login", false], ["GET /api/health", false],
    ["GET /files/[fileId]", false], ["GET (other)", false], ["(prefetch)", false],
  ])("%s is a page: %s", (route, page) => { expect(isPage(route)).toBe(page); });
  it("are slowest first", () => {
    expect(byRoute([row(1, "GET /", [10]), row(2, "GET /login", [900]), row(3, "GET /", [20])]).map(item => [item.route, item.count])).toEqual([["GET /login", 1], ["GET /", 2]]);
  });
});

describe("page experience", () => {
  it("is the 75th percentile per page, or nothing", () => {
    const samples = [1, 2, 3, 4].map(value => ({ page: "/", metric: "LCP", value }));
    expect(vitalsByPage(samples)).toEqual([{ page: "/", metrics: [{ metric: "LCP", samples: 4, p75: 3 }, { metric: "INP", samples: 0, p75: null }, { metric: "CLS", samples: 0, p75: null }] }]);
  });
});

describe("breaking point", () => {
  const step = (users: number, p95: number, errorRate = 0) => ({ users, p95, errorRate, perSecond: 1, p50: 1, p99: 1 });
  it("is the first step that misses a target", () => {
    expect(breakingPoint([step(10, 100), step(50, 900), step(100, 1200), step(200, 900)], 1000, 0.01)).toEqual({ supported: 50, broke: 100 });
    expect(breakingPoint([step(10, 100), step(50, 100, 0.01)], 1000, 0.01)).toEqual({ supported: 10, broke: 50 });
  });
  it("may not be reached, or be the first step", () => {
    expect(breakingPoint([step(10, 100)], 1000, 0.01)).toEqual({ supported: 10, broke: null });
    expect(breakingPoint([step(10, 5000)], 1000, 0.01)).toEqual({ supported: 0, broke: 10 });
  });
});

describe("chart geometry", () => {
  it("rounds the top up", () => { expect([0, 3, 240, 250, 999, 1001].map(niceMax)).toEqual([1, 5, 250, 250, 1000, 2000]); });
  it("breaks the line at a gap and marks a lone point", () => {
    expect(linePath([1, 2, null, 3], index => index, value => value)).toBe("M0.0 1.0L1.0 2.0M3.0 3.0h0");
  });
});
