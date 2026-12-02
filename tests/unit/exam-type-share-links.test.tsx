// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";

// Task 2's "Share an exam" (C1) with "Which exam first": the course page's share links carry the exam chosen there, and the
// forms they open pre-select only a type that was given or detected. The course page keeps the practice and Question Bank
// cards hidden inside the new dashboard.
const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(), requireUser: vi.fn(), requireAdmin: vi.fn(), getCourseById: vi.fn(), getExamTypeChoices: vi.fn(),
  getUploadOptions: vi.fn(), getTermOptions: vi.fn(),
}));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not found"); }, redirect: (url: string) => { throw new Error(`NEXT_REDIRECT ${url}`); } }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.getCurrentUser, requireUser: mocks.requireUser, requireAdmin: mocks.requireAdmin }));
vi.mock("@/lib/courses", () => ({ getCourseById: mocks.getCourseById }));
vi.mock("@/lib/my-courses-actions", () => ({ addCourseAction: vi.fn(), removeCourseAction: vi.fn() }));
vi.mock("@/lib/my-courses", () => ({ isInMyCourses: vi.fn().mockResolvedValue(false) }));
vi.mock("@/lib/exam-type-choice", async importOriginal => ({ ...(await importOriginal<typeof import("@/lib/exam-type-choice")>()), getExamTypeChoices: mocks.getExamTypeChoices }));
vi.mock("@/lib/uploads", async original => ({ ...await original<typeof import("@/lib/uploads")>(), getUploadOptions: mocks.getUploadOptions }));
vi.mock("@/lib/file-metadata", async original => ({ ...await original<typeof import("@/lib/file-metadata")>(), getTermOptions: mocks.getTermOptions }));
import CoursePage from "@/app/courses/[courseId]/page";
import UploadExamPage from "@/app/admin/uploads/exams/page";
import SubmitPage from "@/app/submit/page";

const course = { id: "course-a", code: "EECE350", name: "Computer Networks", faculty: { name: "Engineering" }, professors: [] };
const student = { id: "student-a", role: "STUDENT" };
const admin = { id: "admin-a", role: "ADMIN" };
const final = { type: "FINAL" as const, slug: "final", label: "Final", papers: 4 };
const exam1 = { type: "EXAM_1" as const, slug: "exam-1", label: "Exam 1", papers: 1 };
const coursePage = async (exam?: string) => renderToStaticMarkup(await CoursePage({
  params: Promise.resolve({ courseId: "course-a" }), searchParams: Promise.resolve(exam === undefined ? {} : { exam }),
})).replaceAll("&amp;", "&");
const submit = async (query: Record<string, string>) => render(await SubmitPage({ searchParams: Promise.resolve(query) }));
const examTypeField = () => screen.getByRole("combobox", { name: /^Exam type/ }) as HTMLSelectElement;

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.getCourseById.mockResolvedValue(course);
  mocks.getExamTypeChoices.mockResolvedValue([exam1, final]);
  mocks.getCurrentUser.mockResolvedValue(student);
  mocks.requireUser.mockResolvedValue(student);
  mocks.requireAdmin.mockResolvedValue(admin);
  mocks.getUploadOptions.mockResolvedValue([{ id: "course-a", code: "EECE350", name: "Computer Networks", professors: [] }]);
  mocks.getTermOptions.mockResolvedValue([]);
});
afterEach(cleanup);

describe("the course page's share links", () => {
  it("carry the chosen exam on the exam link only", async () => {
    const html = await coursePage("final");
    expect(html).toContain('href="/submit?courseId=course-a&category=EXAM&examType=FINAL"');
    expect(html).toContain('href="/submit?courseId=course-a&category=MATERIAL"');
  });
  it("give no exam type while none is chosen", async () => {
    const html = await coursePage();
    expect(html).toContain('href="/submit?courseId=course-a&category=EXAM"');
    expect(html).not.toContain("examType=");
  });
  it("give an admin's upload link the chosen exam too", async () => {
    mocks.getCurrentUser.mockResolvedValue(admin);
    const html = await coursePage("exam-1");
    expect(html).toContain('href="/admin/uploads/exams?courseId=course-a&examType=EXAM_1"');
    expect(html).toContain('href="/admin/uploads/materials?courseId=course-a"');
  });
});

describe("the course page in the new dashboard", () => {
  it("keeps the practice and Question Bank cards hidden, and carries the chosen exam to the Upcomer Exam and Mock Exams", async () => {
    const html = await coursePage("final");
    expect(html).not.toContain("/courses/course-a/practice");
    expect(html).not.toContain('/courses/course-a/questions"');
    expect(html).not.toContain("Question Bank");
    expect(html).toContain('href="/courses/course-a/exam?exam=final"');
    expect(html).toContain('href="/courses/course-a/mock-exams?exam=final"');
    expect(html).toContain("Which exam are you studying for?");
  });
});

describe("the forms the share links open", () => {
  it("pre-select a type given by the link, without saying it was detected", async () => {
    await submit({ courseId: "course-a", category: "EXAM", examType: "FINAL" });
    expect(examTypeField().value).toBe("FINAL");
    expect(screen.queryByTestId("exam-type-detected")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("pre-select nothing for a type that isn't offered, for a material, or with no type at all", async () => {
    for (const query of [{ examType: "QUIZ" }, { examType: "final" }, { examType: "<b>" }, {}] as Array<Record<string, string>>) {
      await submit({ courseId: "course-a", category: "EXAM", ...query });
      expect(examTypeField().value).toBe("");
      cleanup();
    }
    await submit({ courseId: "course-a", category: "MATERIAL", examType: "FINAL" });
    expect(screen.queryByRole("combobox", { name: /^Exam type/ })).toBeNull();
  });
  it("keep a detected type, with its note, after a refusal without JavaScript", async () => {
    await submit({ courseId: "course-a", category: "EXAM", error: "type_required", examType: "MIDTERM", detectedFrom: "file_name" });
    expect(examTypeField().value).toBe("MIDTERM");
    expect(screen.getByTestId("exam-type-detected").textContent).toBe("Detected: Midterm (from the file name)");
  });
  it("send an admin to the admin upload page with the same course and exam type", async () => {
    mocks.requireUser.mockResolvedValue(admin);
    await expect(SubmitPage({ searchParams: Promise.resolve({ courseId: "course-a", category: "EXAM", examType: "FINAL" }) }))
      .rejects.toThrow("NEXT_REDIRECT /admin/uploads/exams?courseId=course-a&examType=FINAL");
    await expect(SubmitPage({ searchParams: Promise.resolve({ courseId: "course-a", category: "EXAM", examType: "QUIZ" }) }))
      .rejects.toThrow(/^NEXT_REDIRECT \/admin\/uploads\/exams\?courseId=course-a$/);
  });
  it("pre-select the given type on the admin exam upload page, and nothing for an unknown one", async () => {
    render(await UploadExamPage({ searchParams: Promise.resolve({ courseId: "course-a", examType: "EXAM_1" }) }));
    expect(examTypeField().value).toBe("EXAM_1");
    cleanup();
    render(await UploadExamPage({ searchParams: Promise.resolve({ courseId: "course-a", examType: "OTHER" }) }));
    expect(examTypeField().value).toBe("");
  });
});
