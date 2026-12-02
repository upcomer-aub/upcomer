import * as Sentry from "@sentry/nextjs";
import { getAdminUser } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Admin-only check that Sentry receives errors and logs: sends a "sentry_test" log line, then throws. The error is
// reported by instrumentation.ts (onRequestError) and appears in Sentry -> Issues; the log line in Sentry -> Logs.
// Without a DSN the route does not exist (404), so it can never be used to fill the server log.
export async function GET() {
  const admin = await getAdminUser("GET /api/admin/sentry-test");
  if (!admin) return Response.json({ error: "forbidden" }, { status: 403 });
  if (!Sentry.isEnabled()) return new Response("Not found", { status: 404 });
  Sentry.logger.info("sentry_test", { userId: admin.id });
  throw new Error("Sentry test error from /api/admin/sentry-test");
}
