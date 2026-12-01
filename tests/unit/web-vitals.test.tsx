// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { useReportWebVitals } = vi.hoisted(() => ({ useReportWebVitals: vi.fn() }));
vi.mock("next/web-vitals", () => ({ useReportWebVitals }));

const beacon = vi.fn();
const load = async (random: number) => {
  vi.resetModules();
  vi.spyOn(Math, "random").mockReturnValue(random);
  const { WebVitals } = await import("@/components/web-vitals");
  render(<WebVitals />);
  return useReportWebVitals.mock.calls.at(-1)![0] as (metric: { name: string; value: number }) => void;
};

beforeEach(() => {
  beacon.mockReset();
  useReportWebVitals.mockReset();
  Object.defineProperty(navigator, "sendBeacon", { value: beacon, configurable: true });
  window.history.pushState({}, "", "/login?next=%2Fprofile");
});
afterEach(() => { vi.restoreAllMocks(); });

describe("page experience reports", () => {
  it("send the metric and the path, without the query", async () => {
    (await load(0.1))({ name: "LCP", value: 12 });
    expect(beacon).toHaveBeenCalledWith("/api/vitals", JSON.stringify({ metric: "LCP", value: 12, path: "/login" }));
  });
  it("leave out other metrics and loads outside the sample", async () => {
    (await load(0.1))({ name: "TTFB", value: 12 });
    (await load(0.9))({ name: "LCP", value: 12 });
    expect(beacon).not.toHaveBeenCalled();
  });
  it("never throw into the page", async () => {
    beacon.mockImplementation(() => { throw new Error("blocked"); });
    const report = await load(0.1);
    expect(() => report({ name: "LCP", value: 12 })).not.toThrow();
  });
});
