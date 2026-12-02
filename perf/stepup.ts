import { appendFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { breakingPoint } from "../lib/metrics/results";
import { checkJmeterLog, END_TO_END_P95_MS, ERROR_RATE, missingLabels, preflight, run } from "./common";
import { perfUrl } from "./guard";
import { parseJtl, type Sample, summarizeStep, type StepSummary } from "./jtl";
import { busyShare, cpuTimes, measured, memoryShare, rampSeconds, schedule, shareOf, STEP_SECONDS, STEPUP_STEPS, THINK_MS, type StepWindow } from "./stepup-plan";

// How many students at once Upcomer serves within the targets (end-to-end page p95 under 1 s, errors under 1%). Each step
// adds students at most 10 a second, then measures 3 minutes; the runner's own CPU and memory are recorded, so a step the
// load generator itself limited is seen. Two modes, both run by .github/workflows/perf.yml, never on a laptop:
//   npx tsx perf/stepup.ts run    on each runner (SHARD of SHARDS, all starting at START_AT): plays its share of students
//   npx tsx perf/stepup.ts merge  once: joins every runner's results per step and writes perf-output/load-<name>.json
// perf/request.json: { kind: "stepup", url, name?, steps?, seconds?, runners?, note? }. Without `steps` it climbs
// STEPUP_STEPS and, on one runner, stops after the first step that misses a target.

type Request = { kind: "stepup"; url: string; name?: string; steps?: number[]; seconds?: number; runners?: number; note?: string };
type RunnerStep = { users: number; window: StepWindow; cpuAverage: number; cpuMax: number; memoryMax: number };
type ShardFile = { shard: number; shards: number; commit: string; coldMs: number; steps: RunnerStep[] };

const NORMAL_USERS = 50;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, Math.max(0, ms)));
const readRequest = async () => JSON.parse(await readFile("perf/request.json", "utf8")) as Request;
const nameOf = (request: Request) => (request.name ?? "stepup").replace(/[^\w-]/g, "-").slice(0, 40);
const passes = (step: StepSummary) => step.p95 < END_TO_END_P95_MS && step.errorRate < ERROR_RATE;

// Samples this runner's CPU and memory every 2 s until stopped.
function watchRunner() {
  const readings: { at: number; cpu: number; memory: number }[] = [];
  let last: ReturnType<typeof cpuTimes> | null = null;
  const timer = setInterval(async () => {
    const [stat, meminfo] = await Promise.all([readFile("/proc/stat", "utf8"), readFile("/proc/meminfo", "utf8")]).catch(() => ["", ""]);
    if (!stat) return;
    const now = cpuTimes(stat);
    if (last) readings.push({ at: Date.now(), cpu: busyShare(last, now), memory: memoryShare(meminfo) });
    last = now;
  }, 2000);
  return {
    between(from: number, to: number) {
      const inside = readings.filter(reading => reading.at >= from && reading.at <= to);
      const cpu = inside.map(reading => reading.cpu);
      return { cpuAverage: cpu.length ? cpu.reduce((a, b) => a + b, 0) / cpu.length : 0, cpuMax: Math.max(0, ...cpu), memoryMax: Math.max(0, ...inside.map(reading => reading.memory)) };
    },
    stop: () => clearInterval(timer),
  };
}

async function runShard() {
  const request = await readRequest();
  const base = perfUrl(request.url);
  const password = process.env.PERF_STUDENT_PASSWORD;
  if (!password) throw new Error("PERF_STUDENT_PASSWORD is not set.");
  const shard = Number(process.env.SHARD ?? 0), shards = Number(process.env.SHARDS ?? 1);
  const steps = request.steps ?? STEPUP_STEPS, seconds = request.seconds ?? STEP_SECONDS;
  const stopEarly = shards === 1 && !request.steps;
  const name = nameOf(request);

  const { coldMs, commit, autosave } = await preflight(base, password);
  // All runners start together at START_AT; a single runner starts now.
  const startAt = Math.max(Date.now() + 5000, Number(process.env.START_AT ?? 0));
  const windows = schedule(steps, startAt, seconds);
  console.log(`Runner ${shard + 1} of ${shards}. Steps start at ${windows.map(window => `${window.users}: ${new Date(window.startsAt).toISOString()}`).join(", ")}`);
  await mkdir("perf-output", { recursive: true });
  const runner = watchRunner();
  const done: RunnerStep[] = [];
  try {
    for (const window of windows) {
      await wait(window.startsAt - Date.now());
      const share = shareOf(window.users, shard, shards);
      const ramp = rampSeconds(window.users);
      const file = path.join("perf-output", `${name}-${window.users}-shard${shard}`);
      await run("jmeter", ["-n", "-t", "perf/jmeter/upcomer.jmx", "-l", `${file}.jtl`, "-j", `${file}.log`, `-Jhost=${new URL(base).hostname}`,
        `-Jusers=${share.users}`, `-Jfirst=${share.first}`, `-Jrampup=${ramp}`, `-Jduration=${Math.round((window.endsAt - window.startsAt) / 1000)}`,
        `-Jautosave=${autosave}`, `-Jthink=${THINK_MS}`, "-Jjmeter.save.saveservice.output_format=csv", "-Jjmeter.save.saveservice.url=false",
        "-Jjmeter.save.saveservice.samplerData=false"]);
      await checkJmeterLog(`${file}.log`, window.users);
      const usage = runner.between(window.measureFrom, window.measureTo);
      done.push({ users: window.users, window, ...usage });
      const step = summarizeStep(window.users, measured(parseJtl(await readFile(`${file}.jtl`, "utf8")), window));
      console.log(`${window.users} students (this runner ${share.users}): ${step.perSecond.toFixed(1)} req/s, page p95 ${step.p95} ms, errors ${(step.errorRate * 100).toFixed(2)}%, runner CPU ${(usage.cpuMax * 100).toFixed(0)}% at most`);
      await writeFile(path.join("perf-output", `${name}-shard${shard}.json`), `${JSON.stringify({ shard, shards, commit, coldMs, steps: done } satisfies ShardFile, null, 2)}\n`);
      if (stopEarly && !passes(step)) {
        console.log(`${window.users} students missed a target; the climb stops here.`);
        break;
      }
    }
  } finally {
    runner.stop();
  }
}

async function merge() {
  const request = await readRequest();
  const name = nameOf(request);
  const files = (await readdir("perf-output")).filter(file => file.startsWith(`${name}-shard`) && file.endsWith(".json"));
  const shards = await Promise.all(files.map(async file => JSON.parse(await readFile(path.join("perf-output", file), "utf8")) as ShardFile));
  if (!shards.length) throw new Error("No runner wrote results.");
  const first = shards.find(shard => shard.shard === 0) ?? shards[0];
  // Only steps every runner finished count.
  const users = first.steps.map(step => step.users).filter(count => shards.every(shard => shard.steps.some(step => step.users === count)));
  const results: (StepSummary & { runnerCpuAverage: number; runnerCpuMax: number; runnerMemoryMax: number; window: { from: string; to: string } })[] = [];
  for (const count of users) {
    const window = first.steps.find(step => step.users === count)!.window;
    const samples: Sample[] = [];
    for (const shard of shards) for (const sample of measured(parseJtl(await readFile(path.join("perf-output", `${name}-${count}-shard${shard.shard}.jtl`), "utf8")), window)) samples.push(sample);
    const missing = missingLabels(samples.map(sample => sample.label));
    if (missing.length) throw new Error(`At ${count} students the measured minutes never reached: ${missing.join(", ")}.`);
    const own = shards.map(shard => shard.steps.find(step => step.users === count)!);
    results.push({
      ...summarizeStep(count, samples), runnerCpuAverage: Math.max(...own.map(step => step.cpuAverage)), runnerCpuMax: Math.max(...own.map(step => step.cpuMax)),
      runnerMemoryMax: Math.max(...own.map(step => step.memoryMax)), window: { from: new Date(window.measureFrom).toISOString(), to: new Date(window.measureTo).toISOString() },
    });
  }

  const point = breakingPoint(results, END_TO_END_P95_MS, ERROR_RATE);
  const result = {
    name, measuredAt: new Date().toISOString(), commit: first.commit, coldMs: first.coldMs, normalUsers: NORMAL_USERS, autosaveMeasured: true,
    runner: { region: "GitHub-hosted runners, region not published", os: "Linux", count: first.shards },
    note: request.note ?? "", breakingPoint: point,
    steps: results.map(({ labels: _labels, failures: _failures, ...step }) => step), details: results,
  };
  await writeFile(`perf-output/load-${name}.json`, `${JSON.stringify(result, null, 2)}\n`);
  const ms = (value: number) => `${Math.round(value)} ms`, pct = (value: number) => `${(value * 100).toFixed(value < 0.1 ? 2 : 0)}%`;
  const text = [
    `## Concurrency: ${name}`, "", `Commit \`${first.commit.slice(0, 7)}\` · ${first.shards} runner(s) · measured 3 min after each ramp`, "",
    "| Students | Requests/s | Page p50 | Page p95 | Page p99 | Errors | Target met | Runner CPU avg / max | Runner memory | Measured (UTC) |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...results.map(step => `| ${step.users} | ${step.perSecond.toFixed(1)} | ${ms(step.p50)} | ${ms(step.p95)} | ${ms(step.p99)} | ${pct(step.errorRate)} | ${passes(step) ? "yes" : "no"} | ${pct(step.runnerCpuAverage)} / ${pct(step.runnerCpuMax)} | ${pct(step.runnerMemoryMax)} | ${step.window.from.slice(11, 19)}–${step.window.to.slice(11, 19)} |`),
    "", "### Slowest requests (last step)", "| Request | Samples | p50 | p95 | p99 | Failed |", "| --- | --- | --- | --- | --- | --- |",
    ...[...(results.at(-1)?.labels ?? [])].sort((a, b) => b.p95 - a.p95).map(item => `| ${item.label} | ${item.samples} | ${ms(item.p50)} | ${ms(item.p95)} | ${ms(item.p99)} | ${item.failed} |`),
    "", "### Failures", ...results.flatMap(step => Object.entries(step.failures).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([failure, count]) => `- ${step.users} students: ${failure} × ${count}`)),
  ].join("\n");
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
}

(process.argv[2] === "merge" ? merge() : runShard()).catch(error => {
  console.error(error instanceof Error ? error.message : "Unknown error");
  process.exitCode = 1;
});
