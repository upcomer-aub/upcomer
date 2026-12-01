import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Public: the commit that is running, set by Railway. The repository is public too.
export async function GET() {
  return NextResponse.json({ commit: process.env.RAILWAY_GIT_COMMIT_SHA ?? "unknown" }, { headers: { "Cache-Control": "no-store" } });
}
