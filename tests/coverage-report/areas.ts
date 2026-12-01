// Which feature a source file belongs to, for the coverage report (tests/coverage-report/summarize.ts). The first match wins, so
// the narrower areas come first. A file matching none is "Shared".

export const COVERAGE_INCLUDE = ["{lib,app,components}/**/*.{ts,tsx}", "middleware.ts", "instrumentation.ts"];
// Declarations hold no code to run. The Prisma client, configs, tests, scripts and seeds are outside COVERAGE_INCLUDE.
export const COVERAGE_EXCLUDE = ["**/*.d.ts"];

const AREAS: [string, RegExp][] = [
  ["Auth and profile", /^(middleware\.ts|lib\/(auth|session-cookie|password-reset|mail|profile)[\w-]*\.ts|app\/(login|signup|forgot-password|reset-password|profile)\/|components\/profile-)/],
  ["Admin", /^(app\/admin\/|app\/api\/admin\/|lib\/(catalog-admin|submission-review|file-management|file-metadata|answer-key|advice-moderation|question-report-admin|question-correction|generated-rubric|log-store)|components\/(catalog-|correction-log|upload-form|file-metadata))/],
  ["Measurements", /^(instrumentation\.ts|lib\/metrics\/|app\/api\/(health|version|vitals)\/|components\/web-vitals)/],
  ["Advice", /^(lib\/advice|components\/(advice|report-advice)|app\/courses\/\[courseId\]\/advice\/)/],
  ["Mock exams", /^(lib\/mock-|components\/mock-|app\/courses\/\[courseId\]\/mock-exams\/)/],
  ["Practice and progress", /^(lib\/(practice|ai-practice|learning|study-next|topic|question-progress|personal-order)|components\/(mark-done|practice|question-progress|study-next|topic|covered-topics|order-switch|resume-scroll)|app\/courses\/\[courseId\]\/(practice|topics|confidence)\/)/],
  ["Ingestion and pipeline", /^(lib\/(ai-|exam-extraction|exam-processing|question-grouping|grouping-eval|question-preview|question-regions|question-content|uploads|upload-rules|submissions|readable-text)|app\/(api\/submissions|submit|my-submissions|question-previews)\/|components\/(submission-form|question-pdf-preview))/],
  ["Question bank", /^(lib\/(question-|consolidated-exam|walkthrough|likelihood-tiers)|components\/(question|consolidated|walkthrough|report-question|source-label)|app\/courses\/\[courseId\]\/(exam|questions)\/)/],
  ["Courses", /^(lib\/(courses|catalog|my-courses|files|file-visibility|search)|app\/page\.tsx|app\/(courses|my-courses|files)\/|components\/(course|resource))/],
];

export const areaOf = (file: string) => AREAS.find(([, pattern]) => pattern.test(file))?.[0] ?? "Shared";
export const layerOf = (file: string) => (file.includes("/") ? `${file.slice(0, file.indexOf("/"))}/` : "root");
