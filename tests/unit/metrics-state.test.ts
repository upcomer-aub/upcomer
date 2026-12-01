import { beforeEach, describe, expect, it, vi } from "vitest";
import { metricsEnabled } from "@/lib/metrics/config";
import { describeQuery, recordQuery } from "@/lib/metrics/queries";
import { markActive, MAX_HEALTH, MAX_MINUTES, MAX_NAMES, MAX_VALUES, MAX_VITALS, metricsState, recordHealth, recordRequest, recordVital, resetMetricsState } from "@/lib/metrics/state";

const at = Date.UTC(2026, 11, 1, 12, 0, 30);
const minute = Date.UTC(2026, 11, 1, 12, 0, 0);

beforeEach(() => { resetMetricsState(); });

describe("recording requests", () => {
  it("counts requests, errors and the slowest per route and minute", () => {
    recordRequest("GET /", 10, false, at);
    recordRequest("GET /", 900, true, at + 1000);
    recordRequest("GET /login", 5, false, at);
    recordRequest("GET /", 20, false, at + 60_000);
    const entry = metricsState().routes.get(minute)!.get("GET /")!;
    expect(entry).toMatchObject({ count: 2, errors: 1, max: 900, values: [10, 900] });
    expect(metricsState().routes.get(minute + 60_000)!.get("GET /")!.count).toBe(1);
  });
  it("bounds values, names and minutes", () => {
    for (let index = 0; index < MAX_VALUES + 10; index++) recordRequest("GET /", 1, false, at);
    expect(metricsState().routes.get(minute)!.get("GET /")).toMatchObject({ count: MAX_VALUES + 10 });
    expect(metricsState().routes.get(minute)!.get("GET /")!.values).toHaveLength(MAX_VALUES);
    for (let index = 0; index < MAX_NAMES + 10; index++) recordRequest(`GET /${index}`, 1, false, at);
    expect(metricsState().routes.get(minute)!.size).toBe(MAX_NAMES);
    for (let index = 1; index <= MAX_MINUTES + 5; index++) recordRequest("GET /", 1, false, at + index * 60_000);
    expect(metricsState().routes.size).toBe(MAX_MINUTES);
    expect(metricsState().routes.has(minute)).toBe(false);
  });
  it("bounds reports and health checks", () => {
    for (let index = 0; index < MAX_VITALS + 5; index++) recordVital({ page: "/", metric: "LCP", value: 1, createdAt: new Date(at) });
    for (let index = 0; index < MAX_HEALTH + 5; index++) recordHealth({ minute: new Date(at), instanceId: "a", ok: true, failed: null, databaseMs: 1 });
    expect(metricsState().vitals).toHaveLength(MAX_VITALS);
    expect(metricsState().health).toHaveLength(MAX_HEALTH);
  });
});

describe("active users", () => {
  it("keeps a student once, and no admin", () => {
    markActive({ id: "student", role: "STUDENT" });
    markActive({ id: "student", role: "STUDENT" });
    markActive({ id: "admin", role: "ADMIN" });
    expect([...metricsState().active]).toEqual(["student"]);
  });
});

describe("slow queries", () => {
  it.each([
    ['SELECT "public"."Question"."id" FROM "public"."Question" WHERE "public"."Question"."text" = $1', "SELECT", "Question"],
    ['INSERT INTO "public"."Session" ("id") VALUES ($1) RETURNING "public"."Session"."id"', "INSERT", "Session"],
    ['UPDATE "public"."User" SET "name" = $1', "UPDATE", "User"],
    ['DELETE FROM "public"."LogEntry" WHERE 1=1', "DELETE", "LogEntry"],
    ["SELECT 1", "SELECT", "(none)"],
    ["BEGIN", "OTHER", "(none)"],
  ])("%s", (sql, operation, table) => expect(describeQuery(sql)).toEqual({ operation, table }));
  it("never keeps a value written into the statement", () => {
    expect(JSON.stringify(describeQuery(`SELECT * FROM "User" WHERE "email" = 'someone@mail.aub.edu'`))).not.toContain("someone");
  });
  it("records only 200 ms and slower", () => {
    recordQuery('SELECT 1 FROM "User"', 199);
    expect(metricsState().queries.size).toBe(0);
    recordQuery('SELECT 1 FROM "User"', 200);
    recordQuery('SELECT 2 FROM "User"', 400);
    const [entries] = metricsState().queries.values();
    expect([...entries.values()]).toEqual([{ operation: "SELECT", table: "User", count: 2, totalMs: 600, maxMs: 400 }]);
  });
});

describe("when metrics are collected", () => {
  it("only on a production server, unless switched off", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(metricsEnabled()).toBe(true);
    vi.stubEnv("METRICS", "off");
    expect(metricsEnabled()).toBe(false);
    vi.stubEnv("METRICS", "");
    vi.stubEnv("NEXT_PHASE", "phase-production-build");
    expect(metricsEnabled()).toBe(false);
    vi.unstubAllEnvs();
    expect(metricsEnabled()).toBe(false);
  });
});
