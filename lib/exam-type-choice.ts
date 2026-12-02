import { db } from "@/lib/db";
import { COUNTED_EXAM_PAPERS } from "@/lib/file-visibility";
import { EXAM_TYPES, examChoiceLabel, examTypeFromSlug, type OfferedExamType } from "@/lib/file-metadata-rules";
import { logError } from "@/lib/logger";

// "Which exam are you studying for?": the exam types a course's papers can be studied by. A choice is offered only for the
// types that have published papers with questions in the course (as the Upcomer Exam counts them), with how many. The
// choice travels in the address (?exam=final) from the course page to the Upcomer Exam and Mock Exams.
// Papers without one of the four types (none, or Quiz or Other) belong to no choice; an admin gives them one under
// Admin -> Files. A course whose papers have no type at all has no choice, and its pages count every paper, as before.

export type ExamChoice = { type: OfferedExamType; slug: string; label: string; papers: number };
export type ExamChoiceState =
  // No paper of the course has one of the four types: every paper counts, and no choice is shown.
  | { mode: "all" }
  | { mode: "type"; choice: ExamChoice }
  // Several types and none chosen, or the address names one that isn't a choice (`invalid`): the choice is shown first.
  | { mode: "choose"; invalid: boolean };

export async function getExamTypeChoices(courseId: string): Promise<ExamChoice[]> {
  try {
    const rows = await db.courseFile.groupBy({
      by: ["examType"], where: { courseId, ...COUNTED_EXAM_PAPERS, examType: { in: EXAM_TYPES.map(type => type.value) } }, _count: { _all: true },
    });
    const counts = new Map(rows.map(row => [row.examType, row._count._all]));
    return EXAM_TYPES.filter(type => counts.get(type.value)).map(type => ({ type: type.value, slug: type.slug, label: type.label, papers: counts.get(type.value)! }));
  } catch (error) {
    logError("question_bank_retrieval_failed", { courseId, source: "exam_type_choices", errorType: error instanceof Error ? error.name : "Unknown" }, error);
    throw error;
  }
}

// What a page shows for the ?exam= of its address. A course with one type has it chosen without asking. Anything in the
// address that isn't one of the course's choices (an unknown word, or a type this course has no paper of) is ignored and
// the choice is shown with a notice; it is never used to read anything.
export function resolveExamChoice(choices: ExamChoice[], param?: string | string[]): ExamChoiceState {
  if (!choices.length) return { mode: "all" };
  const raw = Array.isArray(param) ? param[0] : param;
  if (raw === undefined || raw.trim() === "") return choices.length === 1 ? { mode: "type", choice: choices[0] } : { mode: "choose", invalid: false };
  const type = examTypeFromSlug(raw);
  const choice = choices.find(item => item.type === type);
  return choice ? { mode: "type", choice } : { mode: "choose", invalid: true };
}

// The label is in lib/file-metadata-rules.ts, so the browser forms can use it too (this file reads the database).
export { examChoiceLabel };
// The ?exam= part of a link for the chosen type, or nothing.
export const examQuery = (state: ExamChoiceState) => (state.mode === "type" ? `exam=${state.choice.slug}` : "");
