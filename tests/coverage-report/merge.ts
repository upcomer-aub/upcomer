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

// Hits are added place by place (a statement, function or branch at the same lines and columns), because the two suites
// compile a file slightly differently and number its parts differently. A place only one suite mapped keeps that suite's
// hits; `differing` lists the files where that happened and how many places, so the reader knows how exact the sum is.
const at = (range: Range) => `${range.start.line}:${range.start.column}-${range.end.line}:${range.end.column}`;

type Located = { statements: Map<string, [Range, number]>; functions: Map<string, [string, Range, number]>; branches: Map<string, [unknown, number[]]> };
// Two parts may share a place, so a repeated key is numbered.
function keyed<T>(entries: [string, T][]) {
  const result = new Map<string, T>();
  for (const [key, value] of entries) {
    let unique = key;
    for (let copy = 2; result.has(unique); copy++) unique = `${key}#${copy}`;
    result.set(unique, value);
  }
  return result;
}

function locate(file: FileCoverage): Located {
  return {
    statements: keyed(Object.entries(file.statementMap).map(([id, range]): [string, [Range, number]] => [at(range), [range, file.s[id] ?? 0]])),
    functions: keyed(Object.entries(file.fnMap).map(([id, fn]): [string, [string, Range, number]] => [at(fn.loc), [fn.name, fn.loc, file.f[id] ?? 0]])),
    branches: keyed(Object.entries(file.b).map(([id, hits]): [string, [unknown, number[]]] => [JSON.stringify([(file.branchMap[id] as { loc?: unknown } | undefined)?.loc ?? id, hits.length]), [file.branchMap[id], hits]])),
  };
}

function join<T>(a: Map<string, T>, b: Map<string, T>, add: (x: T, y: T) => T) {
  const result = new Map(a);
  let different = 0;
  for (const [key, value] of b) {
    const other = result.get(key);
    if (other === undefined) different++;
    result.set(key, other === undefined ? value : add(other, value));
  }
  for (const key of a.keys()) if (!b.has(key)) different++;
  return { values: [...result.values()], different };
}
const numbered = <T>(values: T[]) => Object.fromEntries(values.entries()) as Record<string, T>;

function mergeFile(left: FileCoverage, right: FileCoverage): { file: FileCoverage; different: number } {
  const a = locate(left), b = locate(right);
  const statements = join(a.statements, b.statements, ([range, x], [, y]): [Range, number] => [range, x + y]);
  const functions = join(a.functions, b.functions, ([name, range, x], [, , y]): [string, Range, number] => [name, range, x + y]);
  const branches = join(a.branches, b.branches, ([map, x], [, y]): [unknown, number[]] => [map, x.map((hits, index) => hits + y[index])]);
  return {
    different: statements.different + functions.different + branches.different,
    file: {
      statementMap: numbered(statements.values.map(([range]) => range)), s: numbered(statements.values.map(([, hits]) => hits)),
      fnMap: numbered(functions.values.map(([name, loc]) => ({ name, loc }))), f: numbered(functions.values.map(([, , hits]) => hits)),
      branchMap: numbered(branches.values.map(([map]) => map)), b: numbered(branches.values.map(([, hits]) => hits)),
    },
  };
}

export function merge(a: CoverageMap, b: CoverageMap): { merged: CoverageMap; differing: Record<string, number>; onlyInOne: string[] } {
  const merged: CoverageMap = {}, differing: Record<string, number> = {}, onlyInOne: string[] = [];
  for (const file of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    if (!a[file] || !b[file]) {
      onlyInOne.push(file);
      merged[file] = a[file] ?? b[file];
      continue;
    }
    const result = mergeFile(a[file], b[file]);
    merged[file] = result.file;
    if (result.different) differing[file] = result.different;
  }
  return { merged, differing, onlyInOne };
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
