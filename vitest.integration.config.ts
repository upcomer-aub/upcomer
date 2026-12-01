import { defineConfig } from "vitest/config";
import path from "node:path";
import { bracketPaths } from "./tests/coverage-report/bracket-paths";
import { COVERAGE_EXCLUDE, COVERAGE_INCLUDE } from "./tests/coverage-report/areas";

// Integration tests: real services and a real, migrated database (DATABASE_URL); only the session is faked.
// They run apart from `npm test`, one file at a time, so the unit tests never need a database.
export default defineConfig({
  plugins: [bracketPaths()],
  resolve: { alias: { "@": path.resolve(__dirname) } },
  esbuild: { jsx: "automatic" },
  test: {
    environment: "node", include: ["tests/integration/**/*.test.ts"], fileParallelism: false, testTimeout: 30_000, hookTimeout: 30_000,
    coverage: {
      provider: "v8", include: COVERAGE_INCLUDE, exclude: COVERAGE_EXCLUDE, experimentalAstAwareRemapping: true,
      reporter: ["text-summary", "json", "html"], reportsDirectory: "coverage/integration", reportOnFailure: true,
    },
    env: { AI_EXAM_PIPELINE_ENABLED: "false", AI_MOCK_GRADING_MODE: "keyword" },
  },
});
