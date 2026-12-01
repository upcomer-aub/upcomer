import { describe, expect, it } from "vitest";
import { bracketPaths } from "../coverage-report/bracket-paths";
import { areaOf, layerOf } from "../coverage-report/areas";
import { fileTotals, leastTested, merge, percent, relativePaths, report, type FileCoverage } from "../coverage-report/merge";

const range = (line: number) => ({ start: { line, column: 0 }, end: { line, column: 9 } });
const file = (hits: { s: number[]; f: number[]; b: number[][] }, firstLine = 1): FileCoverage => ({
  statementMap: Object.fromEntries(hits.s.map((_, index) => [index, range(firstLine + index)])), s: Object.fromEntries(hits.s.entries()),
  fnMap: Object.fromEntries(hits.f.map((_, index) => [index, { name: `fn${index}`, loc: range(firstLine + index) }])), f: Object.fromEntries(hits.f.entries()),
  branchMap: {}, b: Object.fromEntries(hits.b.entries()),
});

describe("coverage totals", () => {
  it("counts lines once even when a line holds two statements", () => {
    const data = file({ s: [1, 0], f: [], b: [] });
    data.statementMap["1"] = range(1);
    expect(fileTotals(data).lines).toEqual({ covered: 1, total: 1 });
    expect(fileTotals(data).statements).toEqual({ covered: 1, total: 2 });
  });
  it("rounds down, so 99.96% is never shown as 100%", () => {
    expect(percent({ covered: 9996, total: 10000 })).toBe(99.9);
    expect(percent({ covered: 0, total: 0 })).toBe(100);
  });
  it("groups by layer and by feature", () => {
    const result = report({ "lib/auth.ts": file({ s: [1], f: [1], b: [] }), "app/admin/page.tsx": file({ s: [0], f: [0], b: [[1, 0]] }) });
    expect(result.layers["lib/"].statements).toEqual({ covered: 1, total: 1 });
    expect(result.areas.Admin.branches).toEqual({ covered: 1, total: 2 });
    expect(result.total.statements).toEqual({ covered: 1, total: 2 });
  });
});

describe("merging suites", () => {
  it("adds hits when both suites saw the same code", () => {
    const { merged, differing } = merge({ "lib/a.ts": file({ s: [1, 0], f: [0], b: [[0, 1]] }) }, { "lib/a.ts": file({ s: [0, 2], f: [0], b: [[3, 0]] }) });
    expect(differing).toEqual({});
    expect(merged["lib/a.ts"].s).toEqual({ 0: 1, 1: 2 });
    expect(merged["lib/a.ts"].b).toEqual({ 0: [3, 1] });
  });
  it("keeps a place only one suite mapped, and reports it and files seen by one suite", () => {
    const result = merge({ "lib/a.ts": file({ s: [1], f: [], b: [] }), "lib/b.ts": file({ s: [1], f: [], b: [] }) }, { "lib/a.ts": file({ s: [1], f: [], b: [] }, 5) });
    expect(result.differing).toEqual({ "lib/a.ts": 2 });
    expect(Object.keys(result.merged["lib/a.ts"].s)).toHaveLength(2);
    expect(result.onlyInOne).toEqual(["lib/b.ts"]);
  });
  it("makes paths relative on Windows and Linux", () => {
    const data = file({ s: [], f: [], b: [] });
    expect(Object.keys(relativePaths({ "/work/repo/lib/a.ts": data }, "/work/repo"))).toEqual(["lib/a.ts"]);
    expect(Object.keys(relativePaths({ "C:\\repo\\lib\\a.ts": data }, "C:\\repo"))).toEqual(["lib/a.ts"]);
  });
  it("lists the least tested files with the functions no test calls", () => {
    const result = leastTested({ "lib/auth.ts": file({ s: [0, 0, 1], f: [0, 1], b: [] }), "lib/b.ts": file({ s: [1], f: [1], b: [] }) }, 5);
    expect(result).toEqual([{ file: "lib/auth.ts", area: "Auth and profile", uncoveredStatements: 2, statements: 3, untestedFunctions: ["fn0"] }]);
  });
});

describe("coverage areas", () => {
  it.each([
    ["lib/auth.ts", "Auth and profile"], ["middleware.ts", "Auth and profile"], ["app/login/page.tsx", "Auth and profile"],
    ["app/courses/[courseId]/mock-exams/actions.ts", "Mock exams"], ["lib/mock-marking.ts", "Mock exams"],
    ["lib/advice.ts", "Advice"], ["lib/advice-moderation.ts", "Admin"], ["lib/exam-extraction.ts", "Ingestion and pipeline"],
    ["lib/question-bank.ts", "Question bank"], ["lib/question-progress.ts", "Practice and progress"],
    ["app/courses/[courseId]/page.tsx", "Courses"], ["app/page.tsx", "Courses"], ["app/admin/page.tsx", "Admin"],
    ["lib/metrics/collector.ts", "Measurements"], ["lib/text.ts", "Shared"],
  ])("%s is %s", (path, area) => expect(areaOf(path)).toBe(area));
  it("layers are the top folder", () => {
    expect(layerOf("lib/metrics/a.ts")).toBe("lib/");
    expect(layerOf("middleware.ts")).toBe("root");
  });
});

describe("bracket paths", () => {
  it("are turned back, and other names left alone", () => {
    expect(bracketPaths().resolveId("/app/courses/%5BcourseId%5D/page.tsx")).toBe("/app/courses/[courseId]/page.tsx");
    expect(bracketPaths().resolveId("/lib/a.ts")).toBeUndefined();
  });
});
