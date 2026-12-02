import { AdviceReportStatus, FileCategory, QuestionReportStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { canRetryRun } from "@/lib/exam-processing";
import { logError } from "@/lib/logger";
import { countPendingSubmissions } from "@/lib/submissions";

// Task 2 (C7, QA 6.4, P6): what waits for an admin, per queue, so the admin home shows where work is. Each count is read on
// its own: one that cannot be read is null (the card then shows no count) and never breaks the page. Counts follow each
// queue page's own items: pending files, questions with open reports (one per question, like the reports page), advice with
// open reports, and exams whose latest processing failed or stopped (the ones the processing page offers to retry).
export type AdminOverview = { submissions: number | null; questionReports: number | null; adviceReports: number | null; processing: number | null };

const errorType = (error: unknown) => (error instanceof Error ? error.name : "Unknown");

async function attempt(read: () => Promise<number>, onError: (errorType: string) => void) {
  try {
    return await read();
  } catch (error) {
    onError(errorType(error));
    return null;
  }
}

export async function getAdminOverview(): Promise<AdminOverview> {
  const [submissions, questionReports, adviceReports, processing] = await Promise.all([
    // countPendingSubmissions logs its own failure.
    attempt(countPendingSubmissions, () => undefined),
    attempt(async () => {
      const rows = await db.questionReport.findMany({ where: { status: QuestionReportStatus.OPEN }, select: { id: true, groupId: true } });
      return new Set(rows.map(row => row.groupId ?? row.id)).size;
    }, type => logError("question_report_retrieval_failed", { operation: "admin_overview", errorType: type })),
    attempt(async () => (await db.adviceReport.findMany({ where: { status: AdviceReportStatus.OPEN }, distinct: ["adviceId"], select: { adviceId: true } })).length,
      type => logError("advice_report_queue_failed", { operation: "admin_overview", errorType: type })),
    attempt(async () => {
      const files = await db.courseFile.findMany({
        where: { category: FileCategory.EXAM, processingRuns: { some: {} } },
        select: { processingRuns: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, select: { status: true, createdAt: true } } },
      });
      return files.filter(file => file.processingRuns[0] && canRetryRun(file.processingRuns[0])).length;
    }, type => logError("exam_processing_retrieval_failed", { operation: "admin_overview", errorType: type })),
  ]);
  return { submissions, questionReports, adviceReports, processing };
}
