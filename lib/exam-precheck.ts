import { FileCategory, ProcessingStatus } from "@prisma/client";
import { aiExamPipelineEnabled } from "@/lib/ai-exam-bank";
import { db } from "@/lib/db";
import { ExtractionError, extractExamQuestions } from "@/lib/exam-extraction";
import { processingReason } from "@/lib/exam-processing-reasons";
import { FileUnavailableError, getOriginalFile } from "@/lib/files";
import { logError } from "@/lib/logger";
import { timed } from "@/lib/timing";

// Task 2, change C3 (QA 5.1): an exam must not go live with 0 questions without the admin knowing. Two read-only helpers,
// beside Ali Slim's pipeline (lib/exam-processing.ts), which they never change:
// - checkPendingExams: before publishing, reads each pending exam of the queue page with the same rule-based reader the
//   pipeline uses, and says how many numbered questions it finds. Nothing is saved: processing still runs on publish.
// - getProcessingOutcome: after publishing, reads the result of the run that publishing just finished.
// Neither ever logs a title, a file name or question text.

// "found": the reader found `count` numbered questions. "none": the file itself can't give questions (no text, no
// numbered questions, unreadable, not a PDF, missing), so processing will fail the same way. "unclear": with the AI
// pipeline on, the rule-based reader found text but no numbered questions, which AI processing may still find.
// "unknown": the check itself failed; publishing works as before.
export type QuestionCheck =
  | { status: "found"; count: number }
  | { status: "none" | "unclear"; reason: string; message: string }
  | { status: "unknown" };

type PendingFile = { id: string; category: FileCategory; mimeType?: string | null };

async function checkExam(fileId: string, aiPipeline: boolean): Promise<QuestionCheck> {
  const none = (reason: string): QuestionCheck => ({ status: "none", reason, message: processingReason(reason) });
  try {
    // An admin reads a pending file like its submitter can (lib/file-visibility.ts).
    const { record, bytes } = await getOriginalFile(fileId, { id: "", role: "ADMIN" });
    if (record.mimeType !== "application/pdf") return none("unsupported_type");
    return { status: "found", count: (await extractExamQuestions(bytes)).length };
  } catch (error) {
    if (error instanceof FileUnavailableError) return none("missing_file");
    if (error instanceof ExtractionError) {
      if (error.reason === "no_questions" && aiPipeline) return { status: "unclear", reason: error.reason, message: processingReason(error.reason) };
      return none(error.reason);
    }
    logError("exam_processing_retrieval_failed", { fileId, operation: "question_check", errorType: error instanceof Error ? error.name : "Unknown" }, error);
    return { status: "unknown" };
  }
}

// Only the exams on the page being shown (at most one queue page, 20 files), so the queue stays light.
export function checkPendingExams(files: PendingFile[]): Promise<Map<string, QuestionCheck>> {
  const exams = files.filter(file => file.category === FileCategory.EXAM);
  if (!exams.length) return Promise.resolve(new Map());
  const aiPipeline = aiExamPipelineEnabled();
  return timed("review_queue_question_check", { count: String(exams.length) }, async () =>
    new Map(await Promise.all(exams.map(async file => [file.id, await checkExam(file.id, aiPipeline)] as const))));
}

export type ProcessingOutcome = { ok: true; questionCount: number } | { ok: false; reason: string };

// The latest processing run of a file, right after publishing or uploading it. Null when there is none (a material) or it
// is still running, or when it can't be read: the file is published either way, so this only chooses the message.
export async function getProcessingOutcome(fileId: string): Promise<ProcessingOutcome | null> {
  try {
    const run = await db.fileProcessingRun.findFirst({ where: { fileId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { status: true, reason: true } });
    if (!run || run.status === ProcessingStatus.RUNNING) return null;
    if (run.status === ProcessingStatus.FAILED) return { ok: false, reason: run.reason ?? "unexpected" };
    return { ok: true, questionCount: await db.question.count({ where: { fileId } }) };
  } catch (error) {
    logError("exam_processing_retrieval_failed", { fileId, operation: "processing_outcome", errorType: error instanceof Error ? error.name : "Unknown" }, error);
    return null;
  }
}
