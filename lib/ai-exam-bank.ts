import type { Prisma } from "@prisma/client";
import { isAiConfigured } from "@/lib/ai-client";
import { requestAiExamBank, type AiExamPaper } from "@/lib/ai-exam-prompt";
import { db } from "@/lib/db";
import { ExtractionError, readExamBlocks } from "@/lib/exam-extraction";
import { getOriginalFile } from "@/lib/files";
import { courseExams } from "@/lib/question-bank";
import { isUsableQuestion } from "@/lib/question-content";
import { pdfQuestionRegions } from "@/lib/question-preview";

export function aiExamPipelineEnabled(env = process.env) {
  const enabled = env.AI_EXAM_PIPELINE_ENABLED?.trim() || "true";
  return enabled === "true" && isAiConfigured(env);
}

export class AiExamBankError extends Error {
  constructor(public reason: "ai_exam_unavailable" | "ai_exam_invalid" | "ai_exam_too_large" | "superseded") { super(reason); }
}

function courseSnapshot(client: Prisma.TransactionClient, courseId: string) {
  return client.courseFile.findMany({
    where: courseExams(courseId), orderBy: { id: "asc" },
    select: {
      id: true, year: true, mimeType: true, updatedAt: true,
      questions: {
        orderBy: { number: "asc" },
        select: { id: true, number: true, text: true, excludedFromBank: true, updatedAt: true },
      },
    },
  });
}

// With a focus file, other unprocessed uploads are left for their own processing run. An admin rebuild can
// submit several unprocessed PDFs together. Existing rows are ranked alongside the new PDFs with their IDs intact.
export async function prepareAiExamBank(courseId: string, focusFileId?: string, replacement?: Uint8Array) {
  const snapshot = await courseSnapshot(db, courseId);
  if (focusFileId && !snapshot.some(file => file.id === focusFileId)) throw new AiExamBankError("superseded");
  const papers: AiExamPaper[] = [];
  const existing = new Map<string, Map<string, string>>();
  const layouts = new Map<string, Awaited<ReturnType<typeof readExamBlocks>>>();
  for (const file of snapshot) {
    const bytes = file.id === focusFileId ? replacement : undefined;
    const unprocessed = !file.questions.length && (!focusFileId || file.id === focusFileId);
    if (bytes || unprocessed) {
      if (!bytes && file.mimeType !== "application/pdf") {
        if (focusFileId) throw new ExtractionError("unsupported_type");
        continue;
      }
      const blocks = await readExamBlocks(bytes ?? (await getOriginalFile(file.id, { id: "", role: "ADMIN" })).bytes);
      layouts.set(file.id, blocks);
      papers.push({ id: file.id, year: file.year, source: "pdf", blocks: blocks.map(({ id, page, x, y, text }) => ({ id, page, x, y, text })) });
      continue;
    }
    const eligible = file.questions.filter(isUsableQuestion);
    if (!eligible.length) continue;
    const blocks = eligible.map(question => ({ id: `q${question.number}`, text: question.text }));
    existing.set(file.id, new Map(eligible.map(question => [`q${question.number}`, question.id])));
    papers.push({ id: file.id, year: file.year, source: "stored_questions", blocks });
  }
  const newQuestions: Prisma.QuestionCreateManyInput[] = [];
  const assignments = new Map<string, string[]>();
  if (papers.length) {
    const result = await requestAiExamBank(papers);
    if (!result.ok) throw new AiExamBankError(result.error === "invalid_output" ? "ai_exam_invalid"
      : result.error === "input_too_large" ? "ai_exam_too_large" : "ai_exam_unavailable");
    for (const group of result.value) {
      for (const [index, occurrence] of group.occurrences.entries()) {
        const key = `${courseId}:${index === group.representative ? "r" : "m"}:${group.key}`;
        const id = existing.get(occurrence.paperId)?.get(occurrence.blockIds[0]);
        if (id) {
          const ids = assignments.get(key) ?? [];
          ids.push(id);
          assignments.set(key, ids);
        }
        else {
          const sourceRegions = pdfQuestionRegions(layouts.get(occurrence.paperId) ?? [], occurrence.blockIds, occurrence.text);
          newQuestions.push({ fileId: occurrence.paperId, number: Number(occurrence.blockIds[0].slice(1)), text: occurrence.text, aiGroupKey: key,
            ...(sourceRegions.length && { sourceRegions }) });
        }
      }
    }
  }
  newQuestions.sort((a, b) => a.fileId.localeCompare(b.fileId) || a.number - b.number);
  const counts = new Map<string, number>();
  for (const question of newQuestions) {
    question.number = (counts.get(question.fileId) ?? 0) + 1;
    counts.set(question.fileId, question.number);
  }
  return { snapshot, newQuestions, assignments, questionCount: focusFileId
    ? counts.get(focusFileId) ?? snapshot.find(file => file.id === focusFileId)!.questions.length : undefined };
}

type PreparedExamBank = Awaited<ReturnType<typeof prepareAiExamBank>>;

export async function assertAiExamSnapshot(tx: Prisma.TransactionClient, courseId: string, prepared: PreparedExamBank) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${courseId}))`;
  const current = await courseSnapshot(tx, courseId);
  if (JSON.stringify(current) !== JSON.stringify(prepared.snapshot)) throw new AiExamBankError("superseded");
}

export async function applyAiExamBank(tx: Prisma.TransactionClient, prepared: PreparedExamBank) {
  if (prepared.newQuestions.length) await tx.question.createMany({ data: prepared.newQuestions });
  for (const [key, ids] of prepared.assignments) {
    await tx.question.updateMany({ where: { id: { in: ids }, OR: [{ aiGroupKey: null }, { aiGroupKey: { not: key } }] }, data: { aiGroupKey: key } });
  }
}
