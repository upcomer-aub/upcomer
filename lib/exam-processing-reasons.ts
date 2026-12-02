// The fixed messages for exam processing reasons (moved unchanged from lib/exam-processing.ts, which re-exports
// processingReason). A pure module, so pages, routes and the review queue's question check (Task 2, C3) can use the
// messages without loading the pipeline. A reason can come from an address (/admin/submissions?reason=…), so only this
// table's own keys count: anything else, including "constructor" or "toString", gets the fallback.
const REASONS: Record<string, string> = {
  no_text: "No extractable text was found in this PDF.",
  no_questions: "No numbered questions were found in this PDF.",
  unreadable_pdf: "The PDF could not be read.",
  unsupported_type: "Question extraction supports PDF exams only.",
  missing_file: "The stored file is missing or unavailable.",
  grouping_failed: "The questions could not be grouped and ranked.",
  ai_exam_unavailable: "AI exam processing is unavailable. Check the provider configuration or retry.",
  ai_exam_invalid: "The AI returned an incomplete or invalid question ranking. Retry processing.",
  ai_exam_too_large: "The course papers exceed the AI exam processing input limit.",
  unexpected: "Processing failed unexpectedly.",
  superseded: "The file changed or a newer processing attempt took over. Open the latest processing result.",
};

export const processingReason = (reason: string | null, fallback = REASONS.unexpected) =>
  reason !== null && Object.hasOwn(REASONS, reason) ? REASONS[reason] : fallback;

// Task 2 (C4): reasons that come from the stored file itself. Retrying reads the same bytes again and fails the same way,
// so the processing page also offers to replace the file (US-73).
const FILE_REASONS = new Set(["no_text", "no_questions", "unreadable_pdf", "unsupported_type", "missing_file"]);
export const isFileProblem = (reason: string | null) => reason !== null && FILE_REASONS.has(reason);
