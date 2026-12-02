"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { logError } from "@/lib/logger";
import { fillMissingSourceRegions, type BackfillCounts } from "@/lib/question-preview-backfill";
import { readString } from "@/lib/text";

// Refreshes one course's question screenshots on the server, where its exam PDFs are stored: the same backfill as
// `npm run backfill:previews -- --refresh --apply --course=<id>`. Regions set automatically are recomputed; corrected and
// excluded questions are never touched. The run logs its counts and IDs (question_previews_filled), never question text.
export async function refreshQuestionScreenshotsAction(formData: FormData) {
  const admin = await requireAdmin("/admin/questions");
  const courseId = readString(formData, "courseId");
  if (!courseId || !await db.course.findUnique({ where: { id: courseId }, select: { id: true } })) redirect("/admin/questions?error=not_found");
  let counts: BackfillCounts;
  try {
    counts = await fillMissingSourceRegions({ apply: true, refresh: true, courseId, userId: admin.id });
  } catch (error) {
    logError("question_previews_fill_failed", { courseId, userId: admin.id, errorType: error instanceof Error ? error.name : "Unknown" }, error);
    redirect("/admin/questions?error=screenshots_failed");
  }
  redirect(`/admin/questions?${new URLSearchParams({
    screenshots: courseId, filled: String(counts.filled), unchanged: String(counts.unchanged),
    noMatch: String(counts.noMatch), fileMissing: String(counts.fileMissing),
  })}`);
}
