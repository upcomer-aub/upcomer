import type { NextRequest } from "next/server";
import { metricsEnabled } from "@/lib/metrics/config";
import { loadRouteTable } from "@/lib/metrics/routes";
import { recordVital } from "@/lib/metrics/state";
import { MAX_BODY_BYTES, parseVital } from "@/lib/metrics/vitals";
import { checkRateLimit, limitFromEnv } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const answer = (status: number) => new Response(null, { status });

// Public: page experience numbers from a sample of visitors' browsers. Nothing about the visitor is stored; the address
// they call from is only the rate limit's key, in memory.
export async function POST(request: NextRequest) {
  // Generous, since a campus network can put many students behind one address; memory is capped in state.ts anyway.
  // Railway's proxy sets x-real-ip. The last forwarded address is the one the nearest proxy saw; earlier ones can be made up.
  const ip = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "unknown";
  if (!checkRateLimit(`vitals:${ip}`, limitFromEnv("VITALS_RATE_LIMIT_PER_MINUTE", 300), 60_000).ok) return answer(429);
  // A body of unknown length is refused, so nothing larger than the cap is ever read.
  if (!(Number(request.headers.get("content-length") ?? NaN) <= MAX_BODY_BYTES)) return answer(413);
  const vital = parseVital(await request.text(), loadRouteTable());
  if (!vital) return answer(400);
  if (metricsEnabled()) recordVital({ ...vital, createdAt: new Date() });
  return answer(204);
}
