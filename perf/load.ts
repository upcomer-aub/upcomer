import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { breakingPoint } from "../lib/metrics/results";
import { checkJmeterLog, END_TO_END_P95_MS, ERROR_RATE, missingLabels, preflight, run } from "./common";
import { perfUrl } from "./guard";
import { parseJtl, summarizeStep, type StepSummary } from "./jtl";

// The load test: runs perf/jmeter/upcomer.jmx against the perf environment at each number of students, one JMeter run per
// step, and writes perf-output/load-<kind>.json with each step's numbers. Reads perf/request.json:
// { kind: "smoke" | "full" | "soak", url, users? (soak) }. Run by .github/workflows/perf.yml, never on a laptop.

// think: the mean pause before each request, as a student reads the page (± 1 s). The smoke test only checks that every
// request works, so it pauses less and gets through the whole loop in its short steps.
const PLANS = {
  smoke: { steps: [1, 5], seconds: 30, rampup: 5, think: 1000 },
  full: { steps: [10, 25, 50, 100, 200], seconds: 180, rampup: 30, think: 3000 },
  soak: { steps: [0], seconds: 1800, rampup: 60, think: 3000 },
} as const;
const NORMAL_USERS = 50;
const REST_MS = 20_000;

async function main() {
  const request = JSON.parse(await readFile("perf/request.json", "utf8")) as { kind: keyof typeof PLANS; url: string; users?: number; note?: string };
  const plan = PLANS[request.kind];
  if (!plan) throw new Error(`Unknown kind ${request.kind}.`);
  const base = perfUrl(request.url);
  const password = process.env.PERF_STUDENT_PASSWORD;
  if (!password) throw new Error("PERF_STUDENT_PASSWORD is not set.");
  const steps = request.kind === "soak" ? [Math.min(200, Math.max(1, request.users ?? 25))] : [...plan.steps];

  const { coldMs, commit, autosave } = await preflight(base, password);

  await mkdir("perf-output", { recursive: true });
  const results: StepSummary[] = [];
  for (const [index, users] of steps.entries()) {
    if (index > 0) await new Promise(resolve => setTimeout(resolve, REST_MS));
    const jtl = path.join("perf-output", `${request.kind}-${users}.jtl`);
    const log = path.join("perf-output", `${request.kind}-${users}.log`);
    await run("jmeter", ["-n", "-t", "perf/jmeter/upcomer.jmx", "-l", jtl, "-j", log, `-Jhost=${new URL(base).hostname}`, `-Jusers=${users}`,
      `-Jrampup=${Math.min(plan.rampup, users)}`, `-Jduration=${plan.seconds + Math.min(plan.rampup, users)}`, `-Jautosave=${autosave}`, `-Jthink=${plan.think}`,
      "-Jjmeter.save.saveservice.output_format=csv", "-Jjmeter.save.saveservice.url=false", "-Jjmeter.save.saveservice.samplerData=false"]);
    await checkJmeterLog(log, users);
    const samples = parseJtl(await readFile(jtl, "utf8"));
    const missing = missingLabels(samples.map(sample => sample.label));
    if (missing.length) throw new Error(`At ${users} students the step never reached: ${missing.join(", ")}.`);
    const step = summarizeStep(users, samples);
    results.push(step);
    console.log(`${users} students: ${step.perSecond.toFixed(1)} req/s, page p95 ${step.p95} ms, errors ${(step.errorRate * 100).toFixed(2)}%`);
  }

  const point = breakingPoint(results, END_TO_END_P95_MS, ERROR_RATE);
  const result = {
    name: request.kind, measuredAt: new Date().toISOString(), commit, coldMs, normalUsers: NORMAL_USERS, autosaveMeasured: Boolean(autosave),
    runner: { region: process.env.RUNNER_REGION ?? "GitHub-hosted runner, region not published", os: process.env.RUNNER_OS ?? "" },
    note: request.note ?? "", breakingPoint: point,
    steps: results.map(({ labels: _labels, failures: _failures, ...step }) => step), details: results,
  };
  await writeFile(`perf-output/load-${request.kind}.json`, `${JSON.stringify(result, null, 2)}\n`);
  const ms = (value: number) => `${Math.round(value)} ms`;
  const text = [
    `## Load test: ${request.kind}`, "", `Commit \`${commit.slice(0, 7)}\` · first request ${ms(coldMs)} · autosave ${autosave ? "measured" : "not found"}`, "",
    "| Students | Requests/s | Page p50 | Page p95 | Page p99 | Errors | Target met |", "| --- | --- | --- | --- | --- | --- | --- |",
    ...results.map(step => `| ${step.users} | ${step.perSecond.toFixed(1)} | ${ms(step.p50)} | ${ms(step.p95)} | ${ms(step.p99)} | ${(step.errorRate * 100).toFixed(2)}% | ${step.p95 <= END_TO_END_P95_MS && step.errorRate < ERROR_RATE ? "yes" : "no"} |`),
    "", "### Per request (last step)", "| Request | Samples | p50 | p95 | p99 | Failed |", "| --- | --- | --- | --- | --- | --- |",
    ...(results.at(-1)?.labels ?? []).map(item => `| ${item.label} | ${item.samples} | ${ms(item.p50)} | ${ms(item.p95)} | ${ms(item.p99)} | ${item.failed} |`),
    "", "### Failures", ...results.flatMap(step => Object.entries(step.failures).slice(0, 10).map(([failure, count]) => `- ${step.users} students: ${failure} × ${count}`)),
  ].join("\n");
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : "Unknown error");
  process.exitCode = 1;
});
