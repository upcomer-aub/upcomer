import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// Task 2, change C1: sharing a file starts inside the course, with the course already chosen, and each role gets only the
// action it can take (a student shares for review, an admin uploads and publishes, a visitor logs in first).
const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(), requireUser: vi.fn(), getCourseById: vi.fn(), getCourseExams: vi.fn(), getCourseMaterials: vi.fn(),
  getUploadOptions: vi.fn(), getTermOptions: vi.fn(),
}));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not found"); }, redirect: (url: string) => { throw new Error(`NEXT_REDIRECT ${url}`); } }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.getCurrentUser, requireUser: mocks.requireUser }));
vi.mock("@/lib/courses", () => ({ getCourseById: mocks.getCourseById, getCourseExams: mocks.getCourseExams, getCourseMaterials: mocks.getCourseMaterials }));
vi.mock("@/lib/my-courses-actions", () => ({ addCourseAction: vi.fn() }));
vi.mock("@/lib/my-courses", () => ({ isInMyCourses: vi.fn().mockResolvedValue(false) }));
// Exam types: a course whose papers have no exam type has no "Which exam?" choice (its own tests: exam-type-choice.test.ts).
vi.mock("@/lib/exam-type-choice", async importOriginal => ({ ...(await importOriginal<typeof import("@/lib/exam-type-choice")>()), getExamTypeChoices: vi.fn(async () => []) }));
vi.mock("@/lib/uploads", async original => ({ ...await original<typeof import("@/lib/uploads")>(), getUploadOptions: mocks.getUploadOptions }));
vi.mock("@/lib/file-metadata", async original => ({ ...await original<typeof import("@/lib/file-metadata")>(), getTermOptions: mocks.getTermOptions }));
import CoursePage from "@/app/courses/[courseId]/page";
import ExamsPage from "@/app/courses/[courseId]/exams/page";
import MaterialsPage from "@/app/courses/[courseId]/materials/page";
import SubmitPage from "@/app/submit/page";

const course = { id: "course-a", code: "EECE350", name: "Computer Networks", faculty: { name: "Engineering" }, professors: [] };
const params = { params: Promise.resolve({ courseId: "course-a" }) };
const student = { id: "student-a", role: "STUDENT" };
const admin = { id: "admin-a", role: "ADMIN" };
const page = async (render: () => Promise<React.ReactElement>) => renderToStaticMarkup(await render());
const decode = (html: string) => html.replaceAll("&amp;", "&");

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.getCourseById.mockResolvedValue(course);
  mocks.getCourseExams.mockResolvedValue([]);
  mocks.getCourseMaterials.mockResolvedValue([]);
  mocks.getUploadOptions.mockResolvedValue([{ id: "course-a", code: "EECE350", name: "Computer Networks", professors: [] }, { id: "course-b", code: "MATH201", name: "Calculus", professors: [] }]);
  mocks.getTermOptions.mockResolvedValue([]);
});

describe("the course page", () => {
  it("lets a student share an exam or a material for review with this course already chosen", async () => {
    mocks.getCurrentUser.mockResolvedValue(student);
    const html = decode(await page(() => CoursePage(params)));
    expect(html).toContain('href="/submit?courseId=course-a&category=EXAM"');
    expect(html).toContain('href="/submit?courseId=course-a&category=MATERIAL"');
    expect(html).toContain("Share an exam");
    expect(html).toContain("An admin reviews what you share");
    expect(html).not.toContain("/admin/uploads");
  });
  it("lets an admin upload (published straight away) and manage this course's files, never the review form", async () => {
    mocks.getCurrentUser.mockResolvedValue(admin);
    const html = decode(await page(() => CoursePage(params)));
    expect(html).toContain('href="/admin/uploads/exams?courseId=course-a"');
    expect(html).toContain('href="/admin/uploads/materials?courseId=course-a"');
    expect(html).toContain('href="/admin/files?courseId=course-a"');
    expect(html).toContain("published to this course straight away");
    expect(html).not.toContain("/submit?");
  });
  it("tells a visitor to log in first, without a second Log in link (the header's returns to the course) or any upload link", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    const html = await page(() => CoursePage(params));
    expect(html).toContain("Log in to share it from here.");
    expect(html).not.toContain('href="/login');
    expect(html).not.toContain("/submit?");
    expect(html).not.toContain("/admin/uploads");
  });
});

describe("the exams and materials pages", () => {
  it("offer a student to share a file of that page's kind", async () => {
    mocks.getCurrentUser.mockResolvedValue(student);
    const exams = decode(await page(() => ExamsPage(params)));
    expect(exams).toContain('href="/submit?courseId=course-a&category=EXAM"');
    expect(exams).not.toContain("category=MATERIAL");
    const materials = decode(await page(() => MaterialsPage(params)));
    expect(materials).toContain('href="/submit?courseId=course-a&category=MATERIAL"');
    expect(materials).not.toContain("category=EXAM");
  });
  it("offer an admin the matching upload page", async () => {
    mocks.getCurrentUser.mockResolvedValue(admin);
    expect(decode(await page(() => ExamsPage(params)))).toContain('href="/admin/uploads/exams?courseId=course-a"');
  });
  it("tell a visitor to log in first, with no share link", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    const html = await page(() => MaterialsPage(params));
    expect(html).toContain("Log in to share it from here.");
    expect(html).not.toContain("/submit?");
  });
});

describe("the submit page opened from a course", () => {
  it("has the course chosen and leads back to it", async () => {
    mocks.requireUser.mockResolvedValue(student);
    const html = await page(() => SubmitPage({ searchParams: Promise.resolve({ courseId: "course-a", category: "MATERIAL" }) }));
    expect(html).toContain('href="/courses/course-a"');
    expect(html).toContain("Back to EECE350");
    expect(html).toMatch(/<option value="course-a" selected="">/);
    expect(html).toMatch(/checked="" value="MATERIAL"/);
  });
  it("keeps My Submissions as the way back when opened on its own or with an unknown course", async () => {
    mocks.requireUser.mockResolvedValue(student);
    expect(await page(() => SubmitPage({ searchParams: Promise.resolve({}) }))).toContain('href="/my-submissions"');
    expect(await page(() => SubmitPage({ searchParams: Promise.resolve({ courseId: "nope" }) }))).toContain('href="/my-submissions"');
  });
});
