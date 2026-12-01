import { FileCategory, FileStatus, ProcessingStage, ProcessingStatus, type Prisma } from "@prisma/client";
import { AiExamBankError, aiExamPipelineEnabled, applyAiExamBank, assertAiExamSnapshot, prepareAiExamBank } from "@/lib/ai-exam-bank";
import { db } from "@/lib/db";
import { ExtractionError, extractExamQuestionsWithRegions } from "@/lib/exam-extraction";
import { FileUnavailableError, getOriginalFile } from "@/lib/files";
import { logError } from "@/lib/logger";
import { fillCourseSourceRegions } from "@/lib/question-preview-backfill";
import { rebuildQuestionBank, regroupCourseInTransaction } from "@/lib/question-bank";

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
export const processingReason = (reason: string | null, fallback = REASONS.unexpected) => REASONS[reason ?? ""] ?? fallback;
const STALE_RUN_MS = 15 * 60 * 1000;
const errorType = (error: unknown) => error instanceof Error ? error.name : "Unknown";

class ProcessingSuperseded extends Error { name = "ProcessingSuperseded"; }
type ProcessingFile = { id: string; courseId: string; storageKey: string; updatedAt: Date };

// A stale RUNNING attempt can still be executing when an admin replaces/removes the file or retries it. A time limit
// alone cannot cancel that worker. Fence writes against both the file revision and the current run, under the same
// course -> file lock order as file management, so an old extractor cannot restore obsolete questions after replacement.
async function assertCurrentProcessing(tx: Prisma.TransactionClient, file: ProcessingFile, runId?: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${file.courseId}))`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`exam-processing:${file.id}`}))`;
  const current = await tx.courseFile.findUnique({ where: { id: file.id }, select: { courseId: true, storageKey: true, updatedAt: true, category: true, status: true } });
  if (!current || current.courseId !== file.courseId || current.storageKey !== file.storageKey
    || current.updatedAt.getTime() !== file.updatedAt.getTime() || current.category !== FileCategory.EXAM || current.status !== FileStatus.PUBLISHED) throw new ProcessingSuperseded();
  if (runId) {
    const latest = await tx.fileProcessingRun.findFirst({ where: { fileId: file.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    if (!latest || latest.id !== runId || latest.status !== ProcessingStatus.RUNNING) throw new ProcessingSuperseded();
  }
}

export const canRetryRun = (run: { status: ProcessingStatus; createdAt: Date }, now = new Date()) =>
  run.status === ProcessingStatus.FAILED || (run.status === ProcessingStatus.RUNNING && now.getTime() - run.createdAt.getTime() > STALE_RUN_MS);

// Starts a run for the file. Under a per-file lock, so simultaneous retries (a double click, two admins) start one run:
// the others see a different or RUNNING attempt and are refused. Only a failed or stale latest run may be replaced.
async function startRun(file: ProcessingFile, retry: boolean, expectedRunId?: string) {
  const fileId = file.id;
  return db.$transaction(async tx => {
    await assertCurrentProcessing(tx, file);
    if (retry) {
      const latest = await tx.fileProcessingRun.findFirst({ where: { fileId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
      // A queued click must not retry a different attempt, even if that newer attempt has already failed.
      if (!latest || !canRetryRun(latest) || (expectedRunId !== undefined && latest.id !== expectedRunId)) return null;
    }
    return tx.fileProcessingRun.create({ data: { fileId } });
  });
}

export async function processExamFile(fileId: string, { retry = false, expectedRunId }: { retry?: boolean; expectedRunId?: string } = {}) {
  let file;
  try {
    file = await db.courseFile.findUnique({ where: { id: fileId }, select: { id: true, courseId: true, category: true, status: true, mimeType: true, storageKey: true, updatedAt: true } });
  } catch (error) {
    logError("exam_processing_failed", { fileId, stage: ProcessingStage.EXTRACTION, reason: "unexpected", errorType: error instanceof Error ? error.name : "Unknown" });
    return { ok: false as const, reason: "unexpected" };
  }
  if (!file || file.category !== FileCategory.EXAM || file.status !== FileStatus.PUBLISHED) {
    if (retry) logError("exam_retry_refused", { fileId, reason: "not_eligible" });
    return { ok: false as const, reason: "not_eligible" };
  }
  let run;
  try {
    run = await startRun(file, retry, expectedRunId);
  } catch (error) {
    const reason = error instanceof ProcessingSuperseded ? "superseded" : "unexpected";
    logError("exam_processing_failed", { fileId, stage: ProcessingStage.EXTRACTION, reason, errorType: errorType(error) });
    return { ok: false as const, reason };
  }
  if (!run) {
    logError("exam_retry_refused", { fileId, reason: "not_failed" });
    return { ok: false as const, reason: "not_failed" };
  }
  const started = performance.now();
  const context = { fileId, courseId: file.courseId, runId: run.id, retry: String(retry) };
  logError("exam_processing_started", context);
  let stage: ProcessingStage = ProcessingStage.EXTRACTION;
  try {
    if (aiExamPipelineEnabled()) {
      const prepared = await prepareAiExamBank(file.courseId, fileId);
      stage = ProcessingStage.GROUPING;
      await db.$transaction(async tx => {
        await assertCurrentProcessing(tx, file, run.id);
        await assertAiExamSnapshot(tx, file.courseId, prepared);
        await applyAiExamBank(tx, prepared);
        await regroupCourseInTransaction(tx, file.courseId);
        await tx.fileProcessingRun.update({ where: { id: run.id }, data: { stage, status: ProcessingStatus.SUCCEEDED } });
      }, { timeout: 30_000 });
      const questionCount = prepared.questionCount ?? 0;
      // Questions kept from earlier runs that still have no screenshot get one (best effort).
      await fillCourseSourceRegions(file.courseId);
      logError("exam_processing_completed", { ...context, questionCount: String(questionCount), durationMs: String(Math.round(performance.now() - started)) });
      return { ok: true as const, runId: run.id, questionCount };
    }
    // Older files may already have questions. Keep those rows and just rank them.
    let questionCount = await db.question.count({ where: { fileId } });
    if (!questionCount) {
      if (file.mimeType !== "application/pdf") throw new ExtractionError("unsupported_type");
      const { bytes } = await getOriginalFile(fileId, { id: "", role: "ADMIN" });
      // Each question keeps the part of the PDF it covers, for its screenshot.
      const questions = await extractExamQuestionsWithRegions(bytes);
      await db.$transaction(async tx => {
        await assertCurrentProcessing(tx, file, run.id);
        await tx.question.deleteMany({ where: { fileId } });
        await tx.question.createMany({ data: questions.map(({ text, sourceRegions }, index) => ({ fileId, number: index + 1, text, ...(sourceRegions.length && { sourceRegions }) })) });
      });
      questionCount = questions.length;
    }
    stage = ProcessingStage.GROUPING;
    await db.$transaction(async tx => {
      await assertCurrentProcessing(tx, file, run.id);
      await tx.fileProcessingRun.update({ where: { id: run.id }, data: { stage } });
    });
    const grouped = await rebuildQuestionBank(file.courseId);
    if (!grouped.ok) throw new Error("grouping_failed");
    await db.$transaction(async tx => {
      await assertCurrentProcessing(tx, file, run.id);
      await tx.fileProcessingRun.update({ where: { id: run.id }, data: { status: ProcessingStatus.SUCCEEDED } });
    });
    // Older rows of this course that still have no screenshot get one (best effort).
    await fillCourseSourceRegions(file.courseId);
    logError("exam_processing_completed", { ...context, questionCount: String(questionCount), durationMs: String(Math.round(performance.now() - started)) });
    return { ok: true as const, runId: run.id, questionCount };
  } catch (error) {
    const reason = error instanceof ProcessingSuperseded ? "superseded"
      : error instanceof AiExamBankError ? error.reason
      : error instanceof ExtractionError ? error.reason
      : error instanceof FileUnavailableError ? "missing_file"
      : stage === ProcessingStage.GROUPING ? "grouping_failed" : "unexpected";
    const data = { status: ProcessingStatus.FAILED, stage, reason };
    const saveFailure = error instanceof ProcessingSuperseded
      ? db.fileProcessingRun.updateMany({ where: { id: run.id, status: ProcessingStatus.RUNNING }, data })
      : db.fileProcessingRun.update({ where: { id: run.id }, data });
    await saveFailure.catch(recordError => {
      logError("exam_processing_record_failed", { ...context, stage, reason, errorType: errorType(recordError) });
    });
    logError("exam_processing_failed", { ...context, stage, reason, errorType: errorType(error), durationMs: String(Math.round(performance.now() - started)) });
    return { ok: false as const, runId: run.id, reason };
  }
}

export async function getExamProcessingRuns() {
  try {
    return await db.courseFile.findMany({
      where: { category: FileCategory.EXAM, processingRuns: { some: {} } },
      select: {
        id: true, title: true, course: { select: { code: true } },
        processingRuns: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1 },
      },
      orderBy: { createdAt: "desc" },
    });
  } catch (error) {
    logError("exam_processing_retrieval_failed", { errorType: errorType(error) });
    throw error;
  }
}

export async function retryFailedExam(fileId: string, expectedRunId?: string) {
  let retryRunId: string;
  try {
    const latest = await db.fileProcessingRun.findFirst({ where: { fileId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    if (!latest || !canRetryRun(latest) || (expectedRunId !== undefined && latest.id !== expectedRunId)) {
      logError("exam_retry_refused", { fileId, reason: "not_failed" });
      return { ok: false as const, reason: "not_failed" };
    }
    retryRunId = latest.id;
  } catch (error) {
    logError("exam_processing_failed", { fileId, retry: "true", reason: "unexpected", errorType: errorType(error) });
    return { ok: false as const, reason: "unexpected" };
  }
  // Checked again under the lock when the run starts.
  return processExamFile(fileId, { retry: true, expectedRunId: retryRunId });
}
