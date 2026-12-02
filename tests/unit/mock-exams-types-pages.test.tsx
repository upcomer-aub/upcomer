// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";

// "Which exam?" on the mock exam pages: the choice comes first with several exam types, the form's first field is the
// exam type, and an exam's title names the exam it is for ("Mock Final · 10 questions").

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(), getCurrentUser: vi.fn(), getCourseById: vi.fn(), getExamTypeChoices: vi.fn(),
  getMockExamOptions: vi.fn(), listMyMockExams: vi.fn(), getMockExam: vi.fn(), push: vi.fn(),
  notFound: vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); }),
}));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound, redirect: vi.fn(), useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/lib/auth", () => ({ requireUser: mocks.requireUser, getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/courses", () => ({ getCourseById: mocks.getCourseById }));
vi.mock("@/lib/exam-type-choice", async importOriginal => ({ ...(await importOriginal<typeof import("@/lib/exam-type-choice")>()), getExamTypeChoices: mocks.getExamTypeChoices }));
vi.mock("@/lib/mock-exam-versions", () => ({ getMockExamVersions: vi.fn(async () => ({ current: 1, versions: [] })), checkAlternativeVersion: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/lib/mock-marking", () => ({ markMockExam: async () => ({ ok: false, error: "unexpected" }) }));
vi.mock("@/lib/mock-exams", () => ({
  getMockExamOptions: mocks.getMockExamOptions, listMyMockExams: mocks.listMyMockExams, getMockExam: mocks.getMockExam,
  createMockExam: vi.fn(), saveMockExam: vi.fn(), startMockExam: vi.fn(),
}));
import MockExamPage from "@/app/courses/[courseId]/mock-exams/[mockExamId]/page";
import MockExamsPage from "@/app/courses/[courseId]/mock-exams/page";
import { MockExamForm } from "@/components/mock-exam-form";

const course = { id: "course-a", code: "EECE350", name: "Computer Networks", faculty: { name: "Engineering" }, professors: [] };
const student = { id: "student-1", role: "STUDENT" };
const options = { total: 12, topics: [{ key: "tcp", label: "TCP", count: 5 }], generated: 0 };
const final = { type: "FINAL" as const, slug: "final", label: "Final", papers: 4 };
const exam1 = { type: "EXAM_1" as const, slug: "exam-1", label: "Exam 1", papers: 1 };
const listPage = (exam?: string) =>
  MockExamsPage({ params: Promise.resolve({ courseId: course.id }), searchParams: Promise.resolve(exam === undefined ? {} : { exam }) }).then(renderToStaticMarkup);
const row = (over: Record<string, unknown>) => ({
  id: "mock-1", length: 10, difficulty: "MIXED", topics: [], includeGenerated: false, status: "IN_PROGRESS", createdAt: new Date("2026-11-15T10:00:00Z"),
  submittedAt: null, markedAt: null, timeLimitMinutes: null, startedAt: null, timedOut: false, examType: null, ...over,
});
const sitting = (over: Record<string, unknown> = {}) => ({
  id: "mock-1", courseId: course.id, length: 10, requestedLength: 10, difficulty: "MIXED", topics: [], includeGenerated: false, mixBasis: null, weakTopics: [],
  status: "IN_PROGRESS", timeLimitMinutes: null, startedAt: null, deadlineAt: null, timedOut: false, locked: false, remainingMs: null,
  createdAt: new Date(), submittedAt: null, markedAt: null, examType: null, questions: [], ...over,
});
const examPage = () => MockExamPage({ params: Promise.resolve({ courseId: course.id, mockExamId: "mock-1" }), searchParams: Promise.resolve({}) }).then(renderToStaticMarkup);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireUser.mockResolvedValue(student);
  mocks.getCurrentUser.mockResolvedValue(student);
  mocks.getCourseById.mockResolvedValue(course);
  mocks.getExamTypeChoices.mockResolvedValue([exam1, final]);
  mocks.getMockExamOptions.mockResolvedValue(options);
  mocks.listMyMockExams.mockResolvedValue([]);
});
afterEach(cleanup);

describe("the mock exams page with exam types", () => {
  it("asks which exam first when the course has several types and none is chosen, and shows no form", async () => {
    const html = await listPage();
    expect(html).toContain("Which exam are you studying for?");
    expect(html).toContain('href="/courses/course-a/mock-exams?exam=exam-1"');
    expect(html).toContain('href="/courses/course-a/mock-exams?exam=final"');
    expect(html).toContain("Final · 4 papers");
    expect(html).not.toContain("<form");
    expect(mocks.getMockExamOptions).not.toHaveBeenCalled();
  });

  it("says so when the address names an exam the course has no papers of", async () => {
    const html = await listPage("midterm");
    expect(html).toContain("The exam in the address isn&#x27;t valid, so it was ignored. Choose one below.");
    expect(html).not.toContain("<form");
  });

  it("opens the form for the chosen exam, with the exam type as its first field", async () => {
    const html = await listPage("final");
    expect(mocks.getMockExamOptions).toHaveBeenCalledWith("course-a", "student-1", "FINAL");
    const select = /<select name="examType"[^>]*>(.*?)<\/select>/.exec(html)!;
    expect(select[0]).toContain('required=""');
    expect(select[1]).toBe('<option value="EXAM_1">Exam 1 · 1 paper</option><option value="FINAL" selected="">Final · 4 papers</option>');
    // The first field of the form: before the topics.
    expect(html.indexOf('name="examType"')).toBeLessThan(html.indexOf('name="topic"'));
  });

  it("chooses the only type without asking", async () => {
    mocks.getExamTypeChoices.mockResolvedValue([final]);
    const html = await listPage();
    expect(mocks.getMockExamOptions).toHaveBeenCalledWith("course-a", "student-1", "FINAL");
    expect(html).toContain('<option value="FINAL" selected="">Final · 4 papers</option>');
  });

  it("has no exam type field in a course whose papers have no type", async () => {
    mocks.getExamTypeChoices.mockResolvedValue([]);
    const html = await listPage();
    expect(mocks.getMockExamOptions).toHaveBeenCalledWith("course-a", "student-1", null);
    expect(html).not.toContain('name="examType"');
  });

  it("starts each listed exam with the exam it is for, and keeps older exams as they were", async () => {
    mocks.listMyMockExams.mockResolvedValue([row({ id: "mock-2", examType: "FINAL" }), row({ id: "mock-1" })]);
    const html = await listPage("final");
    expect(html).toContain('<a href="/courses/course-a/mock-exams/mock-2">Mock Final · 10 questions · Mixed · All topics</a>');
    expect(html).toContain('<a href="/courses/course-a/mock-exams/mock-1">10 questions · Mixed · All topics</a>');
  });
});

describe("the mock exams list", () => {
  it("links a marked exam's results after a middle dot", async () => {
    mocks.listMyMockExams.mockResolvedValue([row({ status: "SUBMITTED", submittedAt: new Date(), markedAt: new Date() })]);
    const html = await listPage("final");
    expect(html).toContain('created 2026-11-15 · <a href="/courses/course-a/mock-exams/mock-1/results">Results</a>');
    expect(html).not.toContain(" ? ");
  });
});

describe("the exam type field", () => {
  it("reloads the page for another exam, so the topics and counts follow it", () => {
    render(<MockExamForm courseId="course-a" options={options} examTypes={[exam1, final]} examType="FINAL" />);
    fireEvent.change(screen.getByRole("combobox", { name: /^Exam/ }), { target: { value: "EXAM_1" } });
    expect(mocks.push).toHaveBeenCalledWith("/courses/course-a/mock-exams?exam=exam-1");
  });
});

describe("a mock exam's title", () => {
  it("names the exam it is for and its length", async () => {
    mocks.getMockExam.mockResolvedValue(sitting({ examType: "FINAL" }));
    expect(await examPage()).toContain("<h1>Mock Final · 10 questions</h1>");
  });
  it("stays 'Mock Exam' for an exam made before exam types, which still opens", async () => {
    mocks.getMockExam.mockResolvedValue(sitting());
    expect(await examPage()).toContain("<h1>Mock Exam</h1>");
  });
});
