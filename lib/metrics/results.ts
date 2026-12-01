import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

// Results of the load tests, the reliability experiments and the coverage runs, committed in perf/results after each run.
// They are not live: each names the run it came from. A missing or unreadable file is shown as "not measured yet".

type Counts = { covered: number; total: number };
export type Totals = { lines: Counts; branches: Counts; functions: Counts; statements: Counts };
export type CoverageResult = { commit: string; measuredAt: string; files: number; suites: Record<string, { total: Totals; areas: Record<string, Totals> }> };
export type LoadStep = { users: number; perSecond: number; errorRate: number; p50: number; p95: number; p99: number };
export type LoadResult = { name: string; measuredAt: string; commit: string; coldMs: number | null; normalUsers: number; steps: LoadStep[]; note: string };
export type Experiment = { name: string; availability: number; detectSeconds: number | null; recoverSeconds: number | null; errors: number; note: string };
export type ReliabilityResult = { measuredAt: string; experiments: Experiment[]; soak: { minutes: number; users: number; note: string } | null };

const folder = () => path.join(process.cwd(), "perf", "results");

async function read<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path.join(folder(), file), "utf8")) as T;
  } catch {
    return null;
  }
}

export async function getResults() {
  const files = await readdir(folder()).catch(() => [] as string[]);
  const loads = await Promise.all(files.filter(file => /^load-[\w.-]+\.json$/.test(file)).sort().map(file => read<LoadResult>(file)));
  return {
    coverage: await read<CoverageResult>("coverage.json"),
    reliability: await read<ReliabilityResult>("reliability.json"),
    loads: loads.filter((load): load is LoadResult => load !== null),
  };
}

// The first step that misses a target, and the largest one before it: how many students at once before it gets too slow.
export function breakingPoint(steps: LoadStep[], p95Ms: number, errorRate: number) {
  const ordered = [...steps].sort((a, b) => a.users - b.users);
  const broke = ordered.findIndex(step => step.p95 > p95Ms || step.errorRate >= errorRate);
  return {
    supported: broke === -1 ? ordered.at(-1)?.users ?? null : ordered[broke - 1]?.users ?? 0,
    broke: broke === -1 ? null : ordered[broke].users,
  };
}
