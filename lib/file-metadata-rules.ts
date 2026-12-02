import type { ExamType } from "@prisma/client";

// File metadata rules shared by the server and the browser forms; no database access here.

// The exam types a paper can be given, in the order of a term (AUB courses have Exam 1, Exam 2 and a Final, or a Midterm
// and a Final). Each has a short slug for addresses (?exam=final). QUIZ and OTHER stay in the database for older papers
// but are no longer offered; they still have a label.
export type OfferedExamType = Extract<ExamType, "EXAM_1" | "EXAM_2" | "MIDTERM" | "FINAL">;
export const EXAM_TYPES: { value: OfferedExamType; label: string; slug: string }[] = [
  { value: "EXAM_1", label: "Exam 1", slug: "exam-1" },
  { value: "EXAM_2", label: "Exam 2", slug: "exam-2" },
  { value: "MIDTERM", label: "Midterm", slug: "midterm" },
  { value: "FINAL", label: "Final", slug: "final" },
];
const OLD_LABELS: Partial<Record<ExamType, string>> = { QUIZ: "Quiz", OTHER: "Other" };
export const examTypeLabel = (type: ExamType) => EXAM_TYPES.find(item => item.value === type)?.label ?? OLD_LABELS[type] ?? type;
export const isOfferedExamType = (value: unknown): value is OfferedExamType => EXAM_TYPES.some(item => item.value === value);
export const examTypeSlug = (type: OfferedExamType) => EXAM_TYPES.find(item => item.value === type)!.slug;
// The type of a slug from an address, or null for anything else (case and surrounding spaces don't matter).
export const examTypeFromSlug = (slug: unknown): OfferedExamType | null =>
  typeof slug === "string" ? EXAM_TYPES.find(item => item.slug === slug.trim().toLowerCase())?.value ?? null : null;
// One exam choice with how many papers it has ("Final · 4 papers"), for "Which exam are you studying for?".
export const examChoiceLabel = (choice: { label: string; papers: number }) => `${choice.label} · ${choice.papers} ${choice.papers === 1 ? "paper" : "papers"}`;

export const YEAR_MIN = 1950;
export const latestYear = (now = new Date()) => now.getFullYear() + 1;
export const MAX_TOPIC_LENGTH = 100;

// Found from the form alone, from the database references, or because the file itself is gone.
export type FileMetadataFieldError = "course_required" | "invalid_year" | "topic_too_long" | "invalid_type" | "type_not_allowed" | "type_required";
export type FileMetadataReferenceError = "course_not_found" | "professor_not_assigned" | "term_not_found";
export type FileMetadataError = FileMetadataFieldError | FileMetadataReferenceError | "not_found";

export function fileMetadataMessage(error: string, now = new Date()) {
  switch (error) {
    case "course_required": return "Choose a course.";
    case "course_not_found": return "The selected course doesn't exist.";
    case "invalid_year": return `Year must be a 4-digit year between ${YEAR_MIN} and ${latestYear(now)}.`;
    case "topic_too_long": return `Topic must be ${MAX_TOPIC_LENGTH} characters or fewer.`;
    case "professor_not_assigned": return "The selected professor doesn't teach the selected course.";
    case "term_not_found": return "The selected term doesn't exist.";
    case "invalid_type": return "Choose Exam 1, Exam 2, Midterm, or Final as the exam type.";
    case "type_required": return "Choose the exam type: Exam 1, Exam 2, Midterm, or Final.";
    case "type_not_allowed": return "Only exams have a type.";
    case "not_found": return "That file doesn't exist anymore.";
    default: return "Something went wrong. Please try again.";
  }
}
