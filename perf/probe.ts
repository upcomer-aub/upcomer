import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { actionIdFor, Client } from "../tests/reliability/client";
import { COURSE_CODE, COURSE_ID, perfEmail, perfName, perfUrl } from "./guard";
import { dataSafety, recovery, type Check, type Save, type Tick } from "./recovery";

// The reliability probe: watches the perf environment while a failure is caused in Railway by hand, and reports how long it
// took to notice and to recover, what visitors saw, and whether a confirmed save was ever lost. It reads
// perf/probe-request.json: { name, url, seconds, intervalSeconds? }. Run by .github/workflows/reliability-probe.yml.

const TIMEOUT_MS = 8000;
const SAVE_EVERY = 2;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function check(url: string, good: (body: string) => boolean): Promise<Check> {
  const started = performance.now();
  try {
    const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "cache-control": "no-cache" } });
    const body = await response.text();
    const ok = response.status === 200 && good(body);
    return { ok, status: response.status, ms: Math.round(performance.now() - started), ...(!ok && response.status === 200 && { error: "wrong content" }) };
  } catch (error) {
    return { ok: false, status: 0, ms: Math.round(performance.now() - started), error: error instanceof Error && error.name === "TimeoutError" ? "timeout" : "no connection" };
  }
}

async function logIn(base: string, password: string) {
  const client = new Client(base);
  const page = await client.get("/login", TIMEOUT_MS);
  const reply = await client.postAction("/login", actionIdFor(page.body, "Log in"), { email: perfEmail(1), password }, TIMEOUT_MS);
  if (reply.status !== 303 || reply.location !== "/my-courses") throw new Error("The probe could not log in: was perf:seed run?");
  return client;
}

async function main() {
  const request = JSON.parse(await readFile(process.env.PROBE_REQUEST ?? "perf/probe-request.json", "utf8")) as { name: string; url: string; seconds: number; intervalSeconds?: number };
  const base = perfUrl(request.url);
  const name = request.name.replace(/[^\w-]/g, "-").slice(0, 40);
  const seconds = Math.min(3600, Math.max(30, request.seconds)), interval = Math.min(10, Math.max(5, request.intervalSeconds ?? 5)) * 1000;
  const password = process.env.PERF_STUDENT_PASSWORD;
  if (!password) throw new Error("PERF_STUDENT_PASSWORD is not set.");

  const exam = `${perfName(1)}-mock`, question = `${perfName(1)}-q1`, examPath = `/courses/${COURSE_ID}/mock-exams/${exam}`;
  const client = await logIn(base, password);
  const action = actionIdFor((await client.get(examPath, TIMEOUT_MS)).body, "Save progress");
  const save = async (value: string): Promise<Save["result"]> => {
    try {
      const reply = await client.postAction(examPath, action, { courseId: COURSE_ID, mockExamId: exam, intent: "save", [`answer_${question}`]: value }, TIMEOUT_MS);
      if (reply.status === 303 && reply.location.startsWith("/login")) return "signed_out";
      if (reply.status === 303) return reply.location.includes("saved=1") ? "saved" : "refused";
      return "error";
    } catch {
      return "error";
    }
  };

  const ticks: Tick[] = [], saves: Save[] = [];
  let pending: Promise<void> = Promise.resolve();
  const end = Date.now() + seconds * 1000;
  for (let index = 0; Date.now() < end; index++) {
    const at = Date.now();
    const [health, page] = await Promise.all([
      check(`${base}/api/health`, body => body.includes('"ok"')),
      check(`${base}/courses/${COURSE_ID}`, body => body.includes(COURSE_CODE)),
    ]);
    ticks.push({ at, health, page });
    console.log(`${new Date(at).toISOString()} health ${health.error ?? health.status} ${health.ms} ms, page ${page.error ?? page.status} ${page.ms} ms`);
    if (index % SAVE_EVERY === 0) {
      // One save at a time and in order, without holding up the next probe.
      const value = `probe-${at}`;
      pending = pending.then(async () => { saves.push({ at, value, result: await save(value) }); });
    }
    await wait(Math.max(0, at + interval - Date.now()));
  }
  await pending;

  let stored: string | null = null;
  for (let attempt = 0; attempt < 5 && stored === null; attempt++) {
    try {
      const body = (await (await logIn(base, password)).get(examPath, TIMEOUT_MS)).body;
      stored = body.match(/probe-\d{13}/)?.[0] ?? null;
    } catch {
      await wait(5000);
    }
  }
  const result = { name, measuredAt: new Date().toISOString(), intervalSeconds: interval / 1000, ...recovery(ticks), data: dataSafety(saves, stored) };
  await mkdir("perf-output", { recursive: true });
  await writeFile(`perf-output/probe-${name}.json`, `${JSON.stringify({ ...result, timeline: ticks, saves }, null, 2)}\n`);
  const duration = (value: number | null) => (value === null ? "not seen" : `${value.toFixed(0)} s`);
  const text = [
    `## Reliability probe: ${name}`, "",
    `| Available | Time to detect | Time to recover | Page errors | Saves confirmed | Refused clearly | Sent to log in | Failed with an error | Confirmed data intact |`,
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    `| ${(Math.floor(result.availability * 1000) / 10).toFixed(1)}% of ${result.ticks} | ${duration(result.detectSeconds)} | ${duration(result.recoverSeconds)} | ${Object.entries(result.pageErrors).map(([error, count]) => `${error} × ${count}`).join(", ") || "none"} | ${result.data.saved} | ${result.data.refused} | ${result.data.signed_out} | ${result.data.error} | ${result.data.intact ? "yes" : "NO"} |`,
    "", `Probed every ${interval / 1000} s, so times are exact to about that. Recovery is the first of 3 good probes in a row with no failure after them.`,
  ].join("\n");
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : "Unknown error");
  process.exitCode = 1;
});
