import { OTHER_ROUTE, templateOf, type RouteTable } from "@/lib/metrics/routes";

// What a browser may report to /api/vitals. The address becomes its route template here, so no ID or typed text is stored.
export const VITALS = ["LCP", "INP", "CLS"] as const;
export const MAX_BODY_BYTES = 512;
const MAX_VALUE = 120_000;

export function parseVital(body: string, table: RouteTable) {
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const { metric, value, path } = data as Record<string, unknown>;
  const name = VITALS.find(item => item === metric);
  if (!name || typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > MAX_VALUE) return null;
  if (typeof path !== "string" || !path.startsWith("/") || path.length > 300) return null;
  const page = templateOf(path.split("?", 1)[0], table);
  return page === OTHER_ROUTE ? null : { page, metric: name, value };
}
