import { FileCategory, type ExamType, type Prisma } from "@prisma/client";
import { readFile } from "node:fs/promises";
import { db } from "@/lib/db";
import { detectExamType } from "@/lib/exam-type-detection";
import { firstPagesText } from "@/lib/exam-type-detection-server";
import { resolveStoragePath } from "@/lib/files";
import { logError } from "@/lib/logger";

// Sets the exam type of older exam papers that have none (or Quiz or Other, which are no longer offered), from the file
// name they were uploaded with and the text of their first two pages (detectExamType). Dry run unless `apply`: it only
// counts. A paper nothing is detected for stays as it is and is listed as unknown, for an admin to fix under Admin ->
// Files, "Exam type missing". Only examType is written, and only while it is still the value that was read, so a type an
// admin set meanwhile is never overwritten. Nothing is regrouped (grouping doesn't depend on the type). Logs counts only.

export const MISSING_EXAM_TYPES: ExamType[] = ["QUIZ", "OTHER"];
// Exam papers an admin still has to give one of the four offered types.
export const examTypeMissing = { category: FileCategory.EXAM, OR: [{ examType: null }, { examType: { in: MISSING_EXAM_TYPES } }] } satisfies Prisma.CourseFileWhereInput;

export type ExamTypeBackfillCounts = {
  checked: number; detected: Record<"EXAM_1" | "EXAM_2" | "MIDTERM" | "FINAL", number>; fromFileName: number; fromText: number;
  unknown: number; fileMissing: number; updated: number;
};
export type ExamTypeBackfillResult = { counts: ExamTypeBackfillCounts; unknown: Array<{ id: string; courseCode: string }> };

export async function fillMissingExamTypes({ apply = false, courseId }: { apply?: boolean; courseId?: string } = {}): Promise<ExamTypeBackfillResult> {
  const files = await db.courseFile.findMany({
    where: { ...examTypeMissing, ...(courseId && { courseId }) },
    select: { id: true, examType: true, originalFileName: true, storageKey: true, course: { select: { code: true } } },
    orderBy: [{ courseId: "asc" }, { createdAt: "asc" }],
  });
  const counts: ExamTypeBackfillCounts = { checked: 0, detected: { EXAM_1: 0, EXAM_2: 0, MIDTERM: 0, FINAL: 0 }, fromFileName: 0, fromText: 0, unknown: 0, fileMissing: 0, updated: 0 };
  const unknown: ExamTypeBackfillResult["unknown"] = [];
  for (const file of files) {
    counts.checked++;
    // The name alone may say which exam it is; the PDF is read only when it doesn't.
    let found = detectExamType(file.originalFileName);
    if (!found) {
      let bytes: Uint8Array | null = null;
      try {
        bytes = new Uint8Array(await readFile(resolveStoragePath(file.storageKey)));
      } catch {
        counts.fileMissing++;
      }
      if (bytes) found = detectExamType("", await firstPagesText(bytes));
    }
    if (!found) {
      counts.unknown++;
      unknown.push({ id: file.id, courseCode: file.course.code });
      continue;
    }
    counts.detected[found.type]++;
    if (found.from === "file_name") counts.fromFileName++; else counts.fromText++;
    if (apply) {
      const { count } = await db.courseFile.updateMany({ where: { id: file.id, examType: file.examType }, data: { examType: found.type } });
      counts.updated += count;
    }
  }
  const { detected, ...totals } = counts;
  logError("exam_types_filled", {
    courseId, apply: String(apply),
    ...Object.fromEntries(Object.entries({ ...totals, examOne: detected.EXAM_1, examTwo: detected.EXAM_2, midterm: detected.MIDTERM, final: detected.FINAL }).map(([key, value]) => [key, String(value)])),
  });
  return { counts, unknown };
}
