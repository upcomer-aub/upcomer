import { percentile } from "../lib/metrics/percentile";

// Reads JMeter's CSV results and turns one step into numbers. Pure, unit tested.

export type Sample = { at: number; elapsed: number; label: string; code: string; ok: boolean; failure: string };

// One CSV line; a quoted field may hold commas and doubled quotes.
export function csvFields(line: string) {
  const fields: string[] = [];
  let field = "", quoted = false;
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') { field += '"'; index++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { fields.push(field); field = ""; }
    else field += char;
  }
  fields.push(field);
  return fields;
}

export function parseJtl(text: string): Sample[] {
  const [head, ...lines] = text.split(/\r?\n/).filter(Boolean);
  const names = csvFields(head);
  const at = (name: string) => names.indexOf(name);
  const [time, elapsed, label, code, success, failure] = ["timeStamp", "elapsed", "label", "responseCode", "success", "failureMessage"].map(at);
  return lines.map(csvFields).map(fields => ({
    at: Number(fields[time]), elapsed: Number(fields[elapsed]), label: fields[label], code: fields[code], ok: fields[success] === "true", failure: fields[failure] ?? "",
  }));
}

const stats = (samples: Sample[]) => {
  const sorted = samples.map(sample => sample.elapsed).sort((a, b) => a - b);
  const failed = samples.filter(sample => !sample.ok).length;
  return { samples: samples.length, failed, errorRate: samples.length ? failed / samples.length : 0, p50: percentile(sorted, 0.5), p95: percentile(sorted, 0.95), p99: percentile(sorted, 0.99), max: sorted.at(-1) ?? 0 };
};

// Logging in happens once per student, at the start, and is reported on its own. Page percentiles are pages only; the error
// rate counts every request. Requests per second are over the time the step's samples span.
export function summarizeStep(users: number, samples: Sample[]) {
  const steady = samples.filter(sample => !sample.label.startsWith("login:"));
  const pages = steady.filter(sample => sample.label.startsWith("page:"));
  // A loop, not Math.max(...): a 30-minute step has over 100,000 samples, too many arguments for one call.
  let first = Infinity, last = -Infinity;
  for (const sample of steady) { first = Math.min(first, sample.at); last = Math.max(last, sample.at); }
  const span = steady.length > 1 ? (last - first) / 1000 : 0;
  const all = stats(steady), page = stats(pages);
  const labels = [...new Set(samples.map(sample => sample.label))].sort().map(label => ({ label, ...stats(samples.filter(sample => sample.label === label)) }));
  const failures: Record<string, number> = {};
  for (const sample of steady) if (!sample.ok) {
    const key = `${sample.label}: ${sample.code} ${sample.failure}`.slice(0, 160);
    failures[key] = (failures[key] ?? 0) + 1;
  }
  return {
    users, perSecond: span > 0 ? steady.length / span : 0, errorRate: all.errorRate, p50: page.p50, p95: page.p95, p99: page.p99,
    requests: all.samples, failed: all.failed, labels, failures,
  };
}

export type StepSummary = ReturnType<typeof summarizeStep>;
