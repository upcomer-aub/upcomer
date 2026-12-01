import diagnosticsChannel from "node:diagnostics_channel";
import type { IncomingMessage, ServerResponse } from "node:http";
import { loadRouteTable, templateOf, type RouteTable } from "@/lib/metrics/routes";
import { recordRequest } from "@/lib/metrics/state";

// Times every request from its arrival to the last byte handed to the network, through Node's own HTTP channels. Nothing is
// awaited and the request itself is never changed. Not seen: the network, responses the visitor aborted, and build files.

type Entry = { started: number; method: string; pathname: string; kind: string; failed: boolean };
type HttpMessage = { request: IncomingMessage; response: ServerResponse };

export const PREFETCH_ROUTE = "(prefetch)";
const pathnameOf = (url: string | undefined) => (url ?? "/").split("?", 1)[0];
const ignored = (pathname: string) => pathname.startsWith("/_next/") || pathname === "/favicon.ico";

// "NAV" is a page opened by a link inside the app. Next.js removes these headers later, so they are read at the start.
export function kindOf(method: string, headers: IncomingMessage["headers"]) {
  if (headers["next-router-prefetch"] !== undefined) return "PREFETCH";
  if (headers.rsc !== undefined && method === "GET") return "NAV";
  return method === "HEAD" ? "GET" : method;
}

const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "NAV"]);
export function labelOf(entry: { kind: string; pathname: string }, table: RouteTable) {
  if (entry.kind === "PREFETCH") return PREFETCH_ROUTE;
  return `${METHODS.has(entry.kind) ? entry.kind : "OTHER"} ${templateOf(entry.pathname, table)}`;
}

export function createRequestTimer(table: () => RouteTable = loadRouteTable) {
  const entries = new WeakMap<object, Entry>();
  const inFlight = new Set<Entry>();
  return {
    start({ request, response }: HttpMessage) {
      const pathname = pathnameOf(request.url);
      if (ignored(pathname)) return;
      const method = request.method ?? "GET";
      const entry = { started: performance.now(), method, pathname, kind: kindOf(method, request.headers), failed: false };
      entries.set(request, entry);
      inFlight.add(entry);
      // Also reached when the visitor leaves early, so nothing stays in flight.
      response.once("close", () => inFlight.delete(entry));
    },
    finish({ request, response }: HttpMessage) {
      const entry = entries.get(request);
      if (!entry) return;
      entries.delete(request);
      recordRequest(labelOf(entry, table()), performance.now() - entry.started, entry.failed || response.statusCode >= 500);
    },
    // A page can throw after its 200 was sent; Next.js reports that here, with the address and method only.
    error(url: string, method: string) {
      const pathname = pathnameOf(url);
      for (const entry of inFlight) {
        if (entry.failed || entry.pathname !== pathname || entry.method !== method) continue;
        entry.failed = true;
        return;
      }
    },
  };
}

const shared = globalThis as unknown as { upcomerTimer?: ReturnType<typeof createRequestTimer> };

export function watchRequests() {
  if (shared.upcomerTimer) return;
  const timer = (shared.upcomerTimer = createRequestTimer());
  // A subscriber that throws would reach the server as an uncaught exception, so measuring never throws.
  const safely = (run: (message: HttpMessage) => void) => (message: unknown) => {
    try {
      run(message as HttpMessage);
    } catch {
      // A lost measurement.
    }
  };
  diagnosticsChannel.subscribe("http.server.request.start", safely(timer.start));
  diagnosticsChannel.subscribe("http.server.response.finish", safely(timer.finish));
}

export const markRequestError = (url: string, method: string) => shared.upcomerTimer?.error(url, method);
