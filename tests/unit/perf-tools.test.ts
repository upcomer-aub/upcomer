import { describe, expect, it } from "vitest";
import { perfName, perfUrl, seedAllowed, seedUsers } from "../../perf/guard";
import { csvFields, parseJtl, summarizeStep } from "../../perf/jtl";
import { dataSafety, recovery, type Tick } from "../../perf/recovery";

describe("what the perf tools may touch", () => {
  it("refuses the live site and anything not clearly perf", () => {
    expect(() => perfUrl("https://upcomer-web-production.up.railway.app")).toThrow("live site");
    expect(() => perfUrl("https://upcomer-web-production-perf.up.railway.app")).toThrow("live site");
    expect(() => perfUrl("https://upcomer-web.up.railway.app")).toThrow("perf");
    expect(() => perfUrl("http://upcomer-web-perf.up.railway.app")).toThrow("https");
    expect(() => perfUrl("https://superfast.example")).toThrow("perf");
    expect(() => perfUrl(undefined)).toThrow();
    expect(perfUrl("https://upcomer-web-perf.up.railway.app/some/path")).toBe("https://upcomer-web-perf.up.railway.app");
  });
  it("seeds only where Railway says the environment is perf", () => {
    expect(seedAllowed({ PERF_SEED_ALLOW: "perf", RAILWAY_ENVIRONMENT_NAME: "perf" })).toBe(true);
    expect(seedAllowed({ PERF_SEED_ALLOW: "perf", RAILWAY_ENVIRONMENT_NAME: "production" })).toBe(false);
    expect(seedAllowed({ PERF_SEED_ALLOW: "perf" })).toBe(false);
    expect(seedAllowed({ RAILWAY_ENVIRONMENT_NAME: "perf" })).toBe(false);
  });
  it("seeds 200 students unless PERF_SEED_USERS says otherwise, within limits", () => {
    expect(seedUsers(undefined)).toBe(200);
    expect(seedUsers("")).toBe(200);
    expect(seedUsers("3000")).toBe(3000);
    for (const bad of ["0", "-5", "2.5", "many", "5001"]) expect(() => seedUsers(bad)).toThrow("PERF_SEED_USERS");
    expect(perfName(3000)).toBe("perf-3000");
  });
});

describe("JMeter results", () => {
  it("read quoted fields", () => expect(csvFields('1,"a, ""b""",c')).toEqual(["1", 'a, "b"', "c"]));
  it("summarize a step: pages for percentiles, every request for errors, logging in apart", () => {
    const text = ["timeStamp,elapsed,label,responseCode,responseMessage,threadName,dataType,success,failureMessage",
      "1000,5000,login: submit,303,,t,text,true,",
      ...Array.from({ length: 20 }, (_, index) => `${2000 + index * 100},${(index + 1) * 10},page: course,200,,t,text,true,`),
      "4000,900,save: mock exam form,500,,t,text,false,\"Test failed: code expected, got 500\"",
      "4100,5,page: course,200,,t,text,true,"].join("\n");
    const step = summarizeStep(5, parseJtl(text));
    expect(step).toMatchObject({ users: 5, requests: 22, failed: 1, p50: 100, p95: 190, p99: 200 });
    expect(step.errorRate).toBeCloseTo(1 / 22);
    expect(step.perSecond).toBeCloseTo(22 / 2.1);
    expect(Object.keys(step.failures)).toEqual(["save: mock exam form: 500 Test failed: code expected, got 500"]);
    expect(step.labels.find(item => item.label === "login: submit")).toMatchObject({ samples: 1, p50: 5000 });
  });
});

describe("recovery", () => {
  const ok = { ok: true, status: 200, ms: 50 }, down = { ok: false, status: 0, ms: 8000, error: "no connection" }, sick = { ok: false, status: 503, ms: 20 };
  const ticks = (pattern: string): Tick[] => [...pattern].map((kind, index) => ({
    at: index * 5000, health: kind === "g" || kind === "p" ? ok : kind === "x" ? down : sick, page: kind === "g" ? ok : kind === "s" ? { ok: false, status: 500, ms: 20 } : kind === "p" ? sick : down,
  }));
  it("counts from the last good probe, and recovers at the first of three good ones in a row", () => {
    expect(recovery(ticks("ggxxsggggg"))).toMatchObject({ detectSeconds: 5, recoverSeconds: 20, availability: 0.7, pageErrors: { "no connection": 2, "500": 1 } });
  });
  it("does not call a short good spell a recovery", () => expect(recovery(ticks("gxgggxggg")).recoverSeconds).toBe(30));
  it("sees a failure the health check missed, and an experiment that never failed or never recovered", () => {
    expect(recovery(ticks("ggpggg"))).toMatchObject({ detectSeconds: null, recoverSeconds: 10 });
    expect(recovery(ticks("gggg"))).toMatchObject({ availability: 1, detectSeconds: null, recoverSeconds: null });
    expect(recovery(ticks("ggxxx")).recoverSeconds).toBeNull();
  });
});

describe("data safety", () => {
  const save = (value: string, result: "saved" | "refused" | "signed_out" | "error") => ({ at: 0, value, result });
  it("holds when the last confirmed save, or a later unconfirmed one, is stored", () => {
    const saves = [save("a", "saved"), save("b", "error"), save("c", "signed_out")];
    expect(dataSafety(saves, "a")).toMatchObject({ intact: true, saved: 1, error: 1, signed_out: 1 });
    expect(dataSafety(saves, "c").intact).toBe(true);
  });
  it("fails when a confirmed save is lost", () => {
    expect(dataSafety([save("a", "saved"), save("b", "saved")], "a").intact).toBe(false);
    expect(dataSafety([save("a", "saved")], null).intact).toBe(false);
  });
});
