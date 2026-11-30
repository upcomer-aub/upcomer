"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { AiExamBankError, aiExamPipelineEnabled, applyAiExamBank, assertAiExamSnapshot, prepareAiExamBank } from "@/lib/ai-exam-bank";
import { db } from "@/lib/db";
import { ExtractionError } from "@/lib/exam-extraction";
import { rebuildQuestionBank, regroupCourseInTransaction, type RebuildResult } from "@/lib/question-bank";

async function rebuildWithAi(courseId: string): Promise<RebuildResult | { ok: false; error: string }> {
  try {
    if (!await db.course.findUnique({ where: { id: courseId }, select: { id: true } })) return { ok: false, error: "not_found" };
    const prepared = await prepareAiExamBank(courseId);
    return await db.$transaction(async tx => {
      await assertAiExamSnapshot(tx, courseId, prepared);
      await applyAiExamBank(tx, prepared);
      return (await regroupCourseInTransaction(tx, courseId)).result;
    }, { timeout: 30_000 });
  } catch (error) {
    return { ok: false, error: error instanceof AiExamBankError || error instanceof ExtractionError ? error.reason : "unexpected" };
  }
}

export async function rebuildQuestionBankAction(formData: FormData) {
  await requireAdmin("/admin/questions");
  const courseId = String(formData.get("courseId") ?? "");
  const result = await (aiExamPipelineEnabled() ? rebuildWithAi(courseId) : rebuildQuestionBank(courseId));
  if (result.ok) redirect(`/admin/questions?${new URLSearchParams({ rebuilt: courseId, groups: String(result.groupCount) })}`);
  redirect(`/admin/questions?error=${result.error}`);
}
