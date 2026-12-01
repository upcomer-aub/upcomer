import { access } from "node:fs/promises";
import path from "node:path";
import { db } from "@/lib/db";

// Whether the app can do its work: the database answers and the file storage can be reached.

export type Health = { ok: boolean; failed: "database" | "storage" | null; databaseMs: number | null };
const TIMEOUT_MS = 2000;

function within<T>(work: Promise<T>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS); });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

export async function checkHealth(): Promise<Health> {
  const started = performance.now();
  try {
    await within(db.$queryRaw`SELECT 1`);
  } catch {
    return { ok: false, failed: "database", databaseMs: null };
  }
  const databaseMs = Math.round(performance.now() - started);
  try {
    await within(access(path.resolve(process.env.FILE_STORAGE_ROOT || "public/uploads")));
  } catch {
    return { ok: false, failed: "storage", databaseMs };
  }
  return { ok: true, failed: null, databaseMs };
}

// The public endpoint may be called by anyone, so all calls within two seconds share one check.
const CACHE_MS = 2000;
let cached: { at: number; result: Promise<Health> } | undefined;
export function sharedHealth(now = Date.now()) {
  if (!cached || now - cached.at >= CACHE_MS) cached = { at: now, result: checkHealth() };
  return cached.result;
}
