import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const { requireAdmin, getPerformance, getResults } = vi.hoisted(() => ({ requireAdmin: vi.fn(), getPerformance: vi.fn(), getResults: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireAdmin }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/metrics/report", async importOriginal => ({ ...await importOriginal<typeof import("@/lib/metrics/report")>(), getPerformance }));
vi.mock("@/lib/metrics/results", async importOriginal => ({ ...await importOriginal<typeof import("@/lib/metrics/results")>(), getResults }));
import PerformancePage from "@/app/admin/performance/page";

const none = { count: 0, errors: 0, errorRate: 0, max: 0, p50: 0, p95: 0, p99: 0 };
const empty = { activeUsers: 0, pages: none, all: { ...none, perMinute: 0 }, day: null, week: null, failures: [], timeline: [], routes: [], slowQueries: [], vitals: [] };
const show = async (range?: string) => renderToStaticMarkup(await PerformancePage({ searchParams: Promise.resolve({ range }) }));

beforeEach(() => {
  requireAdmin.mockReset().mockResolvedValue({ id: "admin-1", role: "ADMIN" });
  getPerformance.mockReset().mockResolvedValue(empty);
  getResults.mockReset().mockResolvedValue({ coverage: null, reliability: null, loads: [] });
});

describe("the Performance page", () => {
  it("asks for an admin before reading anything", async () => {
    requireAdmin.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    await expect(show()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(requireAdmin).toHaveBeenCalledWith("/admin/performance");
    expect(getPerformance).not.toHaveBeenCalled();
  });
  it("says what is not measured instead of showing a zero or a pass", async () => {
    const html = await show();
    expect(html).toContain("no data");
    expect(html).toContain("Not measured yet.");
    expect(html).not.toContain("· met");
  });
  it("accepts only its own ranges", async () => {
    await show("24h");
    await show("toString");
    expect(getPerformance.mock.calls).toEqual([["24h"], ["1h"]]);
  });
  it("shows targets met and missed", async () => {
    getPerformance.mockResolvedValue({
      ...empty, activeUsers: 7, pages: { ...none, count: 10, p95: 650 }, all: { ...none, count: 10, perMinute: 1 },
      day: { value: 0.98996, up: 1, expected: 2 }, failures: [{ minute: new Date("2026-12-01T10:00:00Z"), ok: false, failed: "database" }],
      routes: [{ ...none, route: "GET /login", count: 10, p95: 650 }],
    });
    const html = await show();
    expect(html).toContain("98.99%");
    expect(html).toContain("500 ms · missed");
    expect(html).toContain("2026-12-01 10:00 (database)");
    expect(html).toContain("GET /login");
  });
  it("shows committed results with the run they came from", async () => {
    const count = { covered: 1, total: 2 }, totals = { lines: count, branches: count, functions: count, statements: count };
    getResults.mockResolvedValue({
      coverage: { commit: "abcdef1234", measuredAt: "2026-12-01T00:00:00Z", files: 3, suites: { unit: { total: totals, areas: { Admin: totals } } } },
      reliability: { measuredAt: "2026-12-02T00:00:00Z", experiments: [{ name: "Restart", availability: 0.9, detectSeconds: 5, recoverSeconds: null, errors: 2, note: "Plain sentence." }], soak: { minutes: 30, users: 50, note: "Flat." } },
      loads: [{ name: "baseline", measuredAt: "2026-12-02T00:00:00Z", commit: "a", coldMs: 1650, normalUsers: 50, note: "", steps: [{ users: 50, perSecond: 10, errorRate: 0, p50: 100, p95: 900, p99: 950 }, { users: 100, perSecond: 11, errorRate: 0, p50: 100, p95: 1900, p99: 2000 }] }],
    });
    const html = await show();
    for (const text of ["commit abcdef1", "50.0%", "Plain sentence.", "not seen", "Soak test, 30 minutes at 50 students: Flat.", "Up to 50 students at once met the targets; 100 did not.", "1.65 s"]) expect(html).toContain(text);
  });
});
