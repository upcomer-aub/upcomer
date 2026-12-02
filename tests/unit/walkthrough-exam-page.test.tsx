import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ExamQuestion } from "@/lib/consolidated-exam";

// Fix list L3 on the Upcomer Exam page: it asks walkthroughLinkFilter about the cards' source questions and links only the
// ones it allows (without AI: those with a stored walkthrough); with no limit, every card keeps its link.

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(), getCourseById: vi.fn(), getConsolidatedExam: vi.fn(), walkthroughLinkFilter: vi.fn(),
  notFound: vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); }),
}));
// A course whose papers have no exam type: no "Which exam?" choice, every paper counts (as before exam types).
vi.mock("@/lib/exam-type-choice", async importOriginal => ({ ...(await importOriginal<typeof import("@/lib/exam-type-choice")>()), getExamTypeChoices: vi.fn(async () => []) }));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound, redirect: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn(), getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/courses", () => ({ getCourseById: mocks.getCourseById }));
vi.mock("@/lib/consolidated-exam", () => ({ getConsolidatedExam: mocks.getConsolidatedExam }));
vi.mock("@/lib/walkthroughs", () => ({ walkthroughLinkFilter: mocks.walkthroughLinkFilter }));
vi.mock("@/lib/question-progress-actions", () => ({ markQuestionAction: vi.fn() }));
vi.mock("@/lib/question-report-actions", () => ({ reportQuestionAction: vi.fn() }));
import ConsolidatedExamPage from "@/app/courses/[courseId]/exam/page";

const course = { id: "course-a", code: "EECE350", name: "Computer Networks" };
const question = (position: number, sourceQuestionId: string | null): ExamQuestion => ({
  id: `g${position}`, position, rank: position, text: `Question ${position}.`, paperCount: 1, totalPapers: 5, papers: [], tier: "LIKELY", sourceQuestionId,
} as ExamQuestion);
const questions = [question(1, "q-1"), question(2, "q-2"), question(3, null)];
const page = () => ConsolidatedExamPage({ params: Promise.resolve({ courseId: course.id }), searchParams: Promise.resolve({}) }).then(renderToStaticMarkup);
const linked = (html: string) => [...html.matchAll(/aria-label="Step-by-step walkthrough of question (\d+)"/g)].map(match => Number(match[1]));

beforeEach(() => {
  mocks.getCurrentUser.mockReset().mockResolvedValue(null);
  mocks.getCourseById.mockReset().mockResolvedValue(course);
  mocks.getConsolidatedExam.mockReset().mockResolvedValue({ totalPapers: 5, lowConfidence: false, questions, sections: [{ tier: "LIKELY", questions }] });
  mocks.walkthroughLinkFilter.mockReset().mockResolvedValue(null);
});

describe("walkthrough links on the Upcomer Exam page (fix list L3)", () => {
  it("asks about the cards' source questions only", async () => {
    await page();
    expect(mocks.walkthroughLinkFilter).toHaveBeenCalledWith(["q-1", "q-2"]);
  });
  it("links every card with a source question when there is no limit (AI configured)", async () => {
    expect(linked(await page())).toEqual([1, 2]);
  });
  it("links only the allowed cards when limited (no AI: stored walkthroughs only)", async () => {
    mocks.walkthroughLinkFilter.mockResolvedValue(new Set(["q-2"]));
    expect(linked(await page())).toEqual([2]);
    mocks.walkthroughLinkFilter.mockResolvedValue(new Set());
    expect(await page()).not.toContain("Step-by-step walkthrough");
  });
  it("does not ask for a course without questions", async () => {
    mocks.getConsolidatedExam.mockResolvedValue({ totalPapers: 0, lowConfidence: false, questions: [], sections: [] });
    await page();
    expect(mocks.walkthroughLinkFilter).not.toHaveBeenCalled();
  });
});
