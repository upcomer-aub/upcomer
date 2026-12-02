import autocannon from "autocannon";
import { execSync, spawn, type ChildProcess } from "node:child_process";
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { percentile } from "../lib/metrics/percentile";

// The cost of the measurements themselves: the same production build is started with METRICS=off and on, in turns, and
// served the same steady requests. The difference is what collecting adds to a request. Runs on a GitHub Actions runner
// with its own Postgres (perf.yml, kind "overhead"), never against a shared environment.

const PORT = 3000, BASE = `http://127.0.0.1:${PORT}`;
const ROUNDS = 3, SECONDS = 20, RATE = 40;
const PATHS = ["/login", "/courses/course-eece350"];

function start(metrics: "on" | "off") {
  return spawn("npx", ["next", "start", "--port", String(PORT)], { env: { ...process.env, METRICS: metrics, LOG_PERSIST: "off" }, stdio: "ignore", detached: true });
}

async function ready() {
  for (let attempt = 0; attempt < 120; attempt++) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error("The server did not start.");
}

const stop = (server: ChildProcess) => { if (server.pid) try { process.kill(-server.pid, "SIGTERM"); } catch { /* gone */ } };

// Mean and median of one path at a fixed rate, well below what the server can do, so it measures cost and not queueing.
async function measure(path: string) {
  const values: number[] = [];
  await new Promise<void>((resolve, reject) => {
    const instance = autocannon({ url: `${BASE}${path}`, connections: 4, overallRate: RATE, duration: SECONDS }, error => (error ? reject(error) : resolve()));
    instance.on("response", (_client, _status, _bytes, ms) => values.push(ms));
  });
  const sorted = values.sort((a, b) => a - b);
  return { mean: sorted.reduce((sum, ms) => sum + ms, 0) / Math.max(1, sorted.length), p50: percentile(sorted, 0.5), count: sorted.length };
}

async function main() {
  const runs: { metrics: string; path: string; mean: number; p50: number; count: number }[] = [];
  for (let round = 0; round < ROUNDS; round++) {
    for (const metrics of round % 2 ? ["on", "off"] as const : ["off", "on"] as const) {
      const server = start(metrics);
      try {
        await ready();
        // Warm the pages first, so compiling a route never counts.
        for (const path of PATHS) for (let index = 0; index < 20; index++) await fetch(`${BASE}${path}`);
        for (const path of PATHS) runs.push({ metrics, path, ...await measure(path) });
      } finally {
        stop(server);
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
    }
  }
  const median = (values: number[]) => percentile([...values].sort((a, b) => a - b), 0.5);
  const rows = PATHS.map(path => {
    const of = (metrics: string, key: "mean" | "p50") => median(runs.filter(run => run.path === path && run.metrics === metrics).map(run => run[key]));
    return { path, offMean: of("off", "mean"), onMean: of("on", "mean"), offP50: of("off", "p50"), onP50: of("on", "p50") };
  });
  const result = { measuredAt: new Date().toISOString(), commit: process.env.GITHUB_SHA ?? "unknown", rounds: ROUNDS, secondsEach: SECONDS, ratePerSecond: RATE, rows, runs };
  await mkdir("perf-output", { recursive: true });
  await writeFile("perf-output/overhead.json", `${JSON.stringify(result, null, 2)}\n`);
  const f = (value: number) => value.toFixed(2);
  const text = ["## Cost of the measurements", "", `${ROUNDS} rounds, metrics off and on in turns, ${RATE} requests/s for ${SECONDS} s each; medians of the rounds. Target: under 5 ms.`, "",
    "| Page | Mean off | Mean on | Added | p50 off | p50 on | Added |", "| --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map(row => `| ${row.path} | ${f(row.offMean)} ms | ${f(row.onMean)} ms | ${f(row.onMean - row.offMean)} ms | ${row.offP50} ms | ${row.onP50} ms | ${row.onP50 - row.offP50} ms |`)].join("\n");
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
}

main().catch(error => {
  console.error(error);
  try { execSync(`pkill -f "next start"`); } catch { /* none left */ }
  process.exitCode = 1;
});
