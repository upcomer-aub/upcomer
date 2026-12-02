import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { actionIdFor, Client } from "../tests/reliability/client";
import { COURSE_ID, perfEmail, perfName } from "./guard";

// What every load run needs before the load: the perf site's commit, the first request's time, a working login and the
// autosave's action ID, checked with one real autosave. Used by perf/load.ts and perf/stepup.ts.

// Every loop makes each of these; a step that misses one did not measure what it claims to.
export const LOOP_LABELS = ["page: catalog search", "page: course", "page: previous exams", "page: question bank", "page: ordered exam",
  "page: advice", "page: my courses", "page: mock exam", "save: mock exam form", "save: autosave"];
export const END_TO_END_P95_MS = 1000, ERROR_RATE = 0.01;

export const run = (command: string, args: string[], env: Record<string, string> = {}) => new Promise<void>((resolve, reject) => {
  const child = spawn(command, args, { stdio: "inherit", env: { ...process.env, ...env } });
  child.on("exit", code => (code === 0 ? resolve() : reject(new Error(`${command} exited with ${code}`))));
});

// The autosave's action ID is in the page's JavaScript, not in a form.
async function autosaveAction(base: string, client: Client) {
  const html = (await client.get(`/courses/${COURSE_ID}/mock-exams/${perfName(1)}-mock`)).body;
  for (const src of new Set(html.match(/\/_next\/static\/chunks\/[\w/.%-]+\.js/g) ?? [])) {
    const code = await (await fetch(new URL(src, base))).text();
    const id = code.match(/createServerReference\)\("([0-9a-f]{40,})",[^"]*"autosaveMockExamAction"\)/)?.[1];
    if (id) return id;
  }
  return "";
}

export async function preflight(base: string, password: string) {
  // The first request of the run, before anything warms the server, is reported on its own.
  const started = performance.now();
  const first = await fetch(`${base}/`);
  const coldMs = Math.round(performance.now() - started);
  if (first.status !== 200) throw new Error(`The perf site answered ${first.status}.`);
  const commit = ((await (await fetch(`${base}/api/version`)).json()) as { commit: string }).commit;

  const client = new Client(base);
  const login = await client.get("/login");
  const reply = await client.postAction("/login", actionIdFor(login.body, "Log in"), { email: perfEmail(1), password });
  if (reply.status !== 303) throw new Error("Logging in failed: was perf:seed run with the same password?");
  const autosave = await autosaveAction(base, client);
  // Without it the step would leave out the request students make most while sitting an exam, so the run stops here.
  if (!autosave) throw new Error("The autosave action was not found in the exam page's JavaScript.");
  console.log("Autosave action found.");
  // One autosave as the browser sends it (React 19 names the form's fields _1_<name>), so a refusal is explained here
  // rather than only counted. Only the reply's status, type and error code are printed: never an answer.
  const examPath = `/courses/${COURSE_ID}/mock-exams/${perfName(1)}-mock`;
  const form = new FormData();
  for (const [name, value] of Object.entries({ courseId: COURSE_ID, mockExamId: `${perfName(1)}-mock`, intent: "save", [`answer_${perfName(1)}-q2`]: "Preflight" })) form.append(`_1_${name}`, value);
  form.append("0", '["$K1"]');
  const probe = await client.request(examPath, { method: "POST", body: form, headers: { "Next-Action": autosave, Accept: "text/x-component" } });
  const verdict = probe.body.includes('"ok":true') ? "ok" : probe.body.match(/"error":"(\w+)"/)?.[1] ?? (probe.contentType.includes("html") ? "an HTML page" : "unrecognised reply");
  console.log(`Autosave check: ${probe.status} ${probe.contentType.split(";")[0]}, ${verdict}.`);
  if (verdict !== "ok") throw new Error(`The autosave was refused (${verdict}); the load test would count every one as an error.`);
  return { coldMs, commit, autosave };
}

// A thread that crashes records nothing more, so its step would look faster and error-free. Such a step is not reported.
export async function checkJmeterLog(log: string, users: number) {
  if ((await readFile(log, "utf8")).includes("Uncaught Exception")) throw new Error(`A JMeter thread crashed at ${users} students; see ${log}.`);
}

export function missingLabels(labels: Iterable<string>) {
  const seen = new Set(labels);
  return LOOP_LABELS.filter(label => !seen.has(label));
}
