import type { Sample } from "./jtl";

// The step-up test's arithmetic: how many students each runner plays, how long each ramp is, when each step's measured
// window starts and ends, and the runner's CPU from /proc/stat. Pure, unit tested; perf/stepup.ts runs it.

export const STEPUP_STEPS = [300, 400, 600, 800, 1000, 1500, 2000, 3000];
export const STEP_SECONDS = 180;
export const THINK_MS = 3000;
export const REST_MS = 20_000;
// Students arrive at most 10 a second (each login costs the server a bcrypt hash), and at least over 30 s. The first 10 s
// after the ramp are not measured either: JMeter takes a moment to start.
export const rampSeconds = (users: number) => Math.max(30, Math.ceil(users / 10));
export const GRACE_SECONDS = 10;

// Runner `shard` of `shards` plays `users` students from number `first` on; the first runners take any remainder.
export function shareOf(users: number, shard: number, shards: number) {
  const base = Math.floor(users / shards), extra = users % shards;
  const size = (index: number) => base + (index < extra ? 1 : 0);
  let first = 1;
  for (let index = 0; index < shard; index++) first += size(index);
  return { users: size(shard), first };
}

export type StepWindow = { users: number; startsAt: number; measureFrom: number; measureTo: number; endsAt: number };

// Every runner computes the same times from the same start, so their students arrive and are measured together.
export function schedule(steps: number[], startAt: number, seconds = STEP_SECONDS): StepWindow[] {
  let at = startAt;
  return steps.map(users => {
    const measureFrom = at + (rampSeconds(users) + GRACE_SECONDS) * 1000;
    const window = { users, startsAt: at, measureFrom, measureTo: measureFrom + seconds * 1000, endsAt: measureFrom + seconds * 1000 };
    at = window.endsAt + REST_MS;
    return window;
  });
}

export const measured = (samples: Sample[], window: StepWindow) => samples.filter(sample => sample.at >= window.measureFrom && sample.at < window.measureTo);

// /proc/stat's first line: the CPU time spent in each state since boot. Busy share between two readings.
export function cpuTimes(stat: string) {
  const fields = stat.split("\n")[0].trim().split(/\s+/).slice(1).map(Number);
  const idle = (fields[3] ?? 0) + (fields[4] ?? 0);
  return { idle, total: fields.reduce((sum, value) => sum + value, 0) };
}
export function busyShare(before: { idle: number; total: number }, after: { idle: number; total: number }) {
  const total = after.total - before.total;
  return total > 0 ? 1 - (after.idle - before.idle) / total : 0;
}
// /proc/meminfo: the share of memory in use, as `free` counts it (total minus available).
export function memoryShare(meminfo: string) {
  const value = (name: string) => Number(meminfo.match(new RegExp(`^${name}:\\s+(\\d+)`, "m"))?.[1] ?? 0);
  const total = value("MemTotal");
  return total ? 1 - value("MemAvailable") / total : 0;
}
