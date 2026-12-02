import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ groupBy: vi.fn(), logError: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { courseFile: { groupBy: mocks.groupBy } } }));
vi.mock("@/lib/logger", () => ({ logError: mocks.logError }));
import { examChoiceLabel, examQuery, getExamTypeChoices, resolveExamChoice, type ExamChoice } from "@/lib/exam-type-choice";

const final: ExamChoice = { type: "FINAL", slug: "final", label: "Final", papers: 4 };
const exam1: ExamChoice = { type: "EXAM_1", slug: "exam-1", label: "Exam 1", papers: 1 };

beforeEach(() => Object.values(mocks).forEach(mock => mock.mockReset()));

describe("getExamTypeChoices", () => {
  it("offers only the four types the course has counted papers of, in term order, with their counts", async () => {
    mocks.groupBy.mockResolvedValue([{ examType: "FINAL", _count: { _all: 4 } }, { examType: "EXAM_1", _count: { _all: 1 } }]);
    expect(await getExamTypeChoices("course-a")).toEqual([exam1, final]);
    const where = mocks.groupBy.mock.calls[0][0].where;
    // The papers the Upcomer Exam counts: published exams with questions, of one of the four types only.
    expect(where).toMatchObject({ courseId: "course-a", category: "EXAM", status: "PUBLISHED", examType: { in: ["EXAM_1", "EXAM_2", "MIDTERM", "FINAL"] } });
    expect(where.questions).toEqual({ some: { excludedFromBank: false } });
  });
  it("logs a failed read with IDs only and fails the page", async () => {
    mocks.groupBy.mockRejectedValue(new TypeError("boom"));
    await expect(getExamTypeChoices("course-a")).rejects.toThrow("boom");
    expect(mocks.logError).toHaveBeenCalledWith("question_bank_retrieval_failed", { courseId: "course-a", source: "exam_type_choices", errorType: "TypeError" }, expect.any(Error));
  });
});

describe("resolveExamChoice", () => {
  it("counts every paper, with no choice, when no paper has a type", () => {
    expect(resolveExamChoice([], undefined)).toEqual({ mode: "all" });
    expect(resolveExamChoice([], "final")).toEqual({ mode: "all" });
  });
  it("chooses the only type without asking", () => {
    expect(resolveExamChoice([final], undefined)).toEqual({ mode: "type", choice: final });
    expect(resolveExamChoice([final], " ")).toEqual({ mode: "type", choice: final });
  });
  it("asks first when there are several types and none is chosen", () => {
    expect(resolveExamChoice([exam1, final], undefined)).toEqual({ mode: "choose", invalid: false });
  });
  it("takes a valid choice from the address, whatever its case", () => {
    expect(resolveExamChoice([exam1, final], "final")).toEqual({ mode: "type", choice: final });
    expect(resolveExamChoice([exam1, final], "Exam-1")).toEqual({ mode: "type", choice: exam1 });
    expect(resolveExamChoice([exam1, final], ["final", "exam-1"])).toEqual({ mode: "type", choice: final });
  });
  it("ignores a value that isn't one of the course's choices and says so", () => {
    for (const value of ["midterm", "FINAL_EXAM", "<script>", "quiz", "MIDTERM"]) expect(resolveExamChoice([exam1, final], value)).toEqual({ mode: "choose", invalid: true });
    expect(resolveExamChoice([final], "exam-2")).toEqual({ mode: "choose", invalid: true });
  });
  it("labels a choice with its paper count, and links carry its slug", () => {
    expect(examChoiceLabel(final)).toBe("Final · 4 papers");
    expect(examChoiceLabel(exam1)).toBe("Exam 1 · 1 paper");
    expect(examQuery({ mode: "type", choice: exam1 })).toBe("exam=exam-1");
    expect(examQuery({ mode: "all" })).toBe("");
  });
});
