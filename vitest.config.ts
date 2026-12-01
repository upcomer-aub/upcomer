import { defineConfig } from "vitest/config";
import path from "node:path";
import { bracketPaths } from "./tests/coverage-report/bracket-paths";
import { COVERAGE_EXCLUDE, COVERAGE_INCLUDE } from "./tests/coverage-report/areas";

export default defineConfig({
  plugins: [bracketPaths()],
  resolve: { alias: { "@": path.resolve(__dirname) } },
  esbuild: { jsx: "automatic" },
  test: {
    environment: "node", setupFiles: [path.resolve(__dirname, "tests/setup.ts")],
    exclude: ["tests/e2e/**", "tests/integration/**", "node_modules/**"],
    coverage: {
      provider: "v8", include: COVERAGE_INCLUDE, exclude: COVERAGE_EXCLUDE, experimentalAstAwareRemapping: true,
      reporter: ["text-summary", "json", "html"], reportsDirectory: "coverage/unit", reportOnFailure: true,
    },
    env: { AI_EXAM_PIPELINE_ENABLED: "false", AI_MOCK_GRADING_MODE: "keyword" },
  },
});
