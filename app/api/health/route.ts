import { NextResponse } from "next/server";
import { sharedHealth } from "@/lib/metrics/health";

export const dynamic = "force-dynamic";

// Public, for the uptime monitor and the reliability probe. It says only ok or fail; what failed is in HealthCheck and on
// /admin/performance.
export async function GET() {
  const { ok } = await sharedHealth();
  return NextResponse.json({ status: ok ? "ok" : "fail" }, { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
