import { readFileSync } from "node:fs";
import path from "node:path";

// Turns an address into its route template ("/courses/abc" into "/courses/[courseId]"), from the manifest next build
// writes. An address that matches no route becomes "(other)", so a typed or scanned address is never stored.

export type RouteTable = { fixed: Set<string>; dynamic: { page: string; regex: RegExp }[] };
export const OTHER_ROUTE = "(other)";

export function routeTable(manifest: { staticRoutes?: { page: string }[]; dynamicRoutes?: { page: string; regex: string }[] }): RouteTable {
  return {
    fixed: new Set((manifest.staticRoutes ?? []).map(route => route.page)),
    dynamic: (manifest.dynamicRoutes ?? []).map(route => ({ page: route.page, regex: new RegExp(route.regex) })),
  };
}

export function templateOf(pathname: string, table: RouteTable) {
  const trimmed = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  if (table.fixed.has(trimmed)) return trimmed;
  return table.dynamic.find(route => route.regex.test(trimmed))?.page ?? OTHER_ROUTE;
}

const shared = globalThis as unknown as { upcomerRoutes?: RouteTable };

// Without a manifest every address is "(other)" rather than a failure.
export function loadRouteTable() {
  if (shared.upcomerRoutes) return shared.upcomerRoutes;
  try {
    shared.upcomerRoutes = routeTable(JSON.parse(readFileSync(path.join(process.cwd(), ".next", "routes-manifest.json"), "utf8")));
  } catch {
    shared.upcomerRoutes = { fixed: new Set(), dynamic: [] };
  }
  return shared.upcomerRoutes;
}
