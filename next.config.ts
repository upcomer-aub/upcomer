import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";

const config: NextConfig = {
  // PDF.js loads its worker beside its own package in the Node runtime.
  serverExternalPackages: ["pdfjs-dist"],
};

// Sentry's build step. Source maps are uploaded only when SENTRY_AUTH_TOKEN is set (Railway); without it (CI,
// laptops) they are not generated or uploaded, and the build behaves as before. After an upload, the browser source
// maps are deleted from the build, so the live site never serves them. With no DSN, Sentry is off at run time.
const sourceMapUpload = Boolean(process.env.SENTRY_AUTH_TOKEN);

export default withSentryConfig(config, {
  org: process.env.SENTRY_ORG_SLUG,
  project: process.env.SENTRY_PROJECT_SLUG || "upcomer-web",
  authToken: process.env.SENTRY_AUTH_TOKEN,
  sourcemaps: { disable: !sourceMapUpload },
  // Readable stack traces for code in node_modules and Next.js internals too (only matters when uploading).
  widenClientFileUpload: sourceMapUpload,
  // Quiet build logs, except in CI where a failed upload should be visible.
  silent: !process.env.CI,
  // Don't send Sentry's own build telemetry.
  telemetry: false,
  // Smaller browser bundle: no SDK debug messages, and no Session Replay code (Replay is not used).
  bundleSizeOptimizations: { excludeDebugStatements: true, excludeReplayIframe: true, excludeReplayShadowDom: true, excludeReplayWorker: true },
});
