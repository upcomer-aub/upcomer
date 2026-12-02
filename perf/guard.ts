// What the load, probe and seed scripts may touch. Pure, unit tested. Anything not clearly the perf environment is refused.

export const COURSE_ID = "course-eece350";
export const COURSE_CODE = "EECE350";
export const PERF_DOMAIN = "perf.upcomer.test";
export const perfName = (index: number) => `perf-${String(index).padStart(3, "0")}`;
export const perfEmail = (index: number) => `${perfName(index)}@${PERF_DOMAIN}`;
export const QUESTIONS_PER_EXAM = 10;

const LIVE_HOSTS = ["upcomer-web-production.up.railway.app"];

// The address to test: https, with "perf" in its name, and never a live host.
export function perfUrl(raw: string | undefined) {
  if (!raw) throw new Error("No address to test.");
  const url = new URL(raw);
  const host = url.hostname.toLowerCase();
  if (LIVE_HOSTS.includes(host) || /(^|[-.])production([-.]|$)/.test(host)) throw new Error("Refused: this is the live site.");
  if (url.protocol !== "https:" || !/(^|[-.])perf([-.]|$)/.test(host)) throw new Error("Refused: the address must be https and have \"perf\" in its host name.");
  return url.origin;
}

// Railway sets RAILWAY_ENVIRONMENT_NAME itself, so a copied variable alone does not pass.
export function seedAllowed(env: Record<string, string | undefined>) {
  return env.PERF_SEED_ALLOW === "perf" && env.RAILWAY_ENVIRONMENT_NAME === "perf";
}

// How many students perf:seed makes: PERF_SEED_USERS, default 200, at most MAX_SEED_USERS.
export const MAX_SEED_USERS = 5000;
export function seedUsers(raw: string | undefined) {
  if (raw === undefined || raw === "") return 200;
  const count = Number(raw);
  if (!Number.isInteger(count) || count < 1 || count > MAX_SEED_USERS) throw new Error(`PERF_SEED_USERS must be a whole number from 1 to ${MAX_SEED_USERS}.`);
  return count;
}
