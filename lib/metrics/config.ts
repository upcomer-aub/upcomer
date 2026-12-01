// Metrics are collected only by a production server, and METRICS=off switches them off (used to measure their own cost).
// next build also runs with NODE_ENV=production, so its phase is excluded.
export const metricsEnabled = () =>
  process.env.NODE_ENV === "production" && process.env.METRICS !== "off" && process.env.NEXT_PHASE !== "phase-production-build";

export const MINUTE = 60_000;
export const RETENTION_DAYS = 30;
export const SLOW_QUERY_MS = 200;
export const minuteOf = (time: number) => Math.floor(time / MINUTE) * MINUTE;
