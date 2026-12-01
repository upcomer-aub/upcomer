import { SLOW_QUERY_MS } from "@/lib/metrics/config";
import { recordSlowQuery } from "@/lib/metrics/state";

// The operation and the first table of an SQL statement, and nothing else: values, conditions and columns are never kept.
// Prisma quotes tables as "public"."Question"; raw SQL may leave the schema or the quotes out.
const TABLE = /\b(?:FROM|INTO|UPDATE|JOIN)\s+(?:"[^"]+"\s*\.\s*)?"?([A-Za-z_]\w{0,62})"?/i;
const OPERATIONS = new Set(["SELECT", "INSERT", "UPDATE", "DELETE", "WITH"]);

export function describeQuery(sql: string) {
  const operation = /^\s*([A-Za-z]+)/.exec(sql)?.[1].toUpperCase() ?? "";
  return { operation: OPERATIONS.has(operation) ? operation : "OTHER", table: TABLE.exec(sql)?.[1] ?? "(none)" };
}

// Called for every query, so a fast one costs a single comparison.
export function recordQuery(sql: string, durationMs: number) {
  if (durationMs < SLOW_QUERY_MS) return;
  const { operation, table } = describeQuery(sql);
  recordSlowQuery(operation, table, durationMs);
}
