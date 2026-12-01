import { areaOf, layerOf } from "./areas";

// Coverage numbers from the json reports of the unit and integration suites (istanbul's format). Pure, unit tested.

type Position = { line: number; column: number | null };
type Range = { start: Position; end: Position };
export type FileCoverage = {
  statementMap: Record<string, Range>; s: Record<string, number>;
  fnMap: Record<string, { name: string; loc: Range }>; f: Record<string, number>;
  branchMap: Record<string, unknown>; b: Record<string, number[]>;
};
export type CoverageMap = Record<string, FileCoverage>;

export type Count = { covered: number; total: number };
export type Totals = { lines: Count; branches: Count; functions: Count; statements: Count };
export type CoverageReport = { total: Totals; layers: Record<string, Totals>; areas: Record<string, Totals> };

const zero = (): Count => ({ covered: 0, total: 0 });
export const emptyTotals = (): Totals => ({ lines: zero(), branches: zero(), functions: zero(), statements: zero() });
const count = (hits: number[]): Count => ({ covered: hits.filter(hit => hit > 0).length, total: hits.length });
export const percent = ({ covered, total }: Count) => (total === 0 ? 100 : Math.floor((covered / total) * 1000) / 10);

// Keys become paths inside the repository with forward slashes, whatever machine wrote the report.
export function relativePaths(map: CoverageMap, root: string): CoverageMap {
  const base = `${root.replaceAll("\\", "/").replace(/\/$/, "")}/`;
  return Object.fromEntries(Object.entries(map).map(([file, data]) => {
    const path = file.replaceAll("\\", "/");
    return [path.startsWith(base) ? path.slice(base.length) : path, data];
  }));
}

export function fileTotals(file: FileCoverage): Totals {
  const lines = new Map<number, number>();
  for (const [id, range] of Object.entries(file.statementMap)) lines.set(range.start.line, Math.max(lines.get(range.start.line) ?? 0, file.s[id] ?? 0));
  return {
    lines: count([...lines.values()]),
    branches: count(Object.values(file.b).flat()),
    functions: count(Object.values(file.f)),
    statements: count(Object.values(file.s)),
  };
}

export function add(a: Totals, b: Totals): Totals {
  const sum = (key: keyof Totals): Count => ({ covered: a[key].covered + b[key].covered, total: a[key].total + b[key].total });
  return { lines: sum("lines"), branches: sum("branches"), functions: sum("functions"), statements: sum("statements") };
}

export function report(map: CoverageMap): CoverageReport {
  const result: CoverageReport = { total: emptyTotals(), layers: {}, areas: {} };
  for (const [file, data] of Object.entries(map)) {
    const totals = fileTotals(data);
    result.total = add(result.total, totals);
    result.layers[layerOf(file)] = add(result.layers[layerOf(file)] ?? emptyTotals(), totals);
    result.areas[areaOf(file)] = add(result.areas[areaOf(file)] ?? emptyTotals(), totals);
  }
  return result;
}

// Two files can be added hit by hit only when both suites saw the same statements, functions and branches in the same places.
const shape = (file: FileCoverage) => JSON.stringify([
  file.statementMap, Object.entries(file.fnMap).map(([id, fn]) => [id, fn.loc]),
  Object.entries(file.b).map(([id, hits]) => [id, hits.length]),
]);

export function merge(a: CoverageMap, b: CoverageMap): { merged: CoverageMap; mismatched: string[]; onlyInOne: string[] } {
  const merged: CoverageMap = {};
  const mismatched: string[] = [], onlyInOne: string[] = [];
  for (const file of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    const left = a[file], right = b[file];
    if (!left || !right) {
      onlyInOne.push(file);
      merged[file] = left ?? right;
    } else if (shape(left) !== shape(right)) {
      mismatched.push(file);
      merged[file] = left;
    } else {
      const sum = (x: Record<string, number>, y: Record<string, number>) => Object.fromEntries(Object.entries(x).map(([id, hits]) => [id, hits + (y[id] ?? 0)]));
      merged[file] = {
        ...left, s: sum(left.s, right.s), f: sum(left.f, right.f),
        b: Object.fromEntries(Object.entries(left.b).map(([id, hits]) => [id, hits.map((hit, index) => hit + (right.b[id]?.[index] ?? 0))])),
      };
    }
  }
  return { merged, mismatched, onlyInOne };
}

export type Untested = { file: string; area: string; uncoveredStatements: number; statements: number; untestedFunctions: string[] };

// Files with the most statements no test runs, and the names of their functions that no test calls.
export function leastTested(map: CoverageMap, limit: number): Untested[] {
  return Object.entries(map).map(([file, data]) => {
    const { statements } = fileTotals(data);
    const untestedFunctions = Object.entries(data.fnMap).filter(([id, fn]) => !data.f[id] && !fn.name.startsWith("(")).map(([, fn]) => fn.name);
    return { file, area: areaOf(file), uncoveredStatements: statements.total - statements.covered, statements: statements.total, untestedFunctions: [...new Set(untestedFunctions)] };
  }).filter(item => item.uncoveredStatements > 0)
    .sort((x, y) => y.uncoveredStatements - x.uncoveredStatements || x.file.localeCompare(y.file)).slice(0, limit);
}
