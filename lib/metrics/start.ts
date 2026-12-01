import { metricsEnabled, minuteOf } from "@/lib/metrics/config";
import { runMinute } from "@/lib/metrics/flush";
import { watchRequests } from "@/lib/metrics/requests";

const TICK_MS = 5000;
const shared = globalThis as unknown as { upcomerMetricsTimer?: ReturnType<typeof setInterval> };

// Called once by instrumentation.ts when the server starts.
export function startMetrics() {
  if (!metricsEnabled() || shared.upcomerMetricsTimer) return;
  watchRequests();
  // A missing minute counts as down, so the first check runs at once and then at the start of every minute.
  let last = minuteOf(Date.now());
  void runMinute().catch(() => {});
  shared.upcomerMetricsTimer = setInterval(() => {
    const minute = minuteOf(Date.now());
    if (minute === last) return;
    last = minute;
    void runMinute().catch(() => {});
  }, TICK_MS);
  // Never keeps the process alive.
  shared.upcomerMetricsTimer.unref();
}
