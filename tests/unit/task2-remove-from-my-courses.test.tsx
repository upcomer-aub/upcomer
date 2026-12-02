import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// Task 2, change C8 (US-07 acceptance test: "Given a course in My Courses, when removed, then it disappears from the list").
// The action removes only the session user's row for one course; the pages offer it only where the course is in My Courses,
// with the course in the button's name, and say what happened afterwards. The real-database side is in
// tests/integration/task2-remove-from-my-courses.test.ts.
const mocks = vi.hoisted(() => ({
  deleteMany: vi.fn(), count: vi.fn(), findMany: vi.fn(), logError: vi.fn(),
  requireUser: vi.fn(), getCurrentUser: vi.fn(), getCourseById: vi.fn(),
  redirect: vi.fn((url: string) => { throw new Error(`NEXT_REDIRECT ${url}`); }),
}));
vi.mock("@/lib/db", () => ({ db: { userCourse: { deleteMany: mocks.deleteMany, count: mocks.count, findMany: mocks.findMany } } }));
vi.mock("@/lib/logger", () => ({ logError: mocks.logError }));
vi.mock("@/lib/auth", () => ({ requireUser: mocks.requireUser, getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/courses", () => ({ getCourseById: mocks.getCourseById }));
// Exam types: a course whose papers have no exam type has no "Which exam?" choice (its own tests: exam-type-choice.test.ts).
vi.mock("@/lib/exam-type-choice", async importOriginal => ({ ...(await importOriginal<typeof import("@/lib/exam-type-choice")>()), getExamTypeChoices: vi.fn(async () => []) }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect, notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
import { removeCourseFromMyCourses } from "@/lib/my-courses";
import { removeCourseAction } from "@/lib/my-courses-actions";
import CoursePage from "@/app/courses/[courseId]/page";
import MyCoursesPage from "@/app/my-courses/page";

const student = { id: "student-1", role: "STUDENT" };
const eece = { id: "course-eece350", code: "EECE350", name: "Computer Networks", faculty: { name: "Engineering" }, professors: [] };
const math = { id: "course-math201", code: "MATH201", name: "Calculus III", faculty: { name: "Arts and Sciences" }, professors: [] };
const form = (fields: Record<string, string>) => { const data = new FormData(); for (const [k, v] of Object.entries(fields)) data.set(k, v); return data; };
const redirectedTo = async (run: Promise<unknown>) => { await expect(run).rejects.toThrow("NEXT_REDIRECT"); return mocks.redirect.mock.calls.at(-1)?.[0]; };
const coursePage = async (params: Record<string, string> = {}) =>
  renderToStaticMarkup(await CoursePage({ params: Promise.resolve({ courseId: eece.id }), searchParams: Promise.resolve(params) }));
const myCourses = async (params: Record<string, string> = {}) => renderToStaticMarkup(await MyCoursesPage({ searchParams: Promise.resolve(params) }));

beforeEach(() => {
  Object.values(mocks).forEach(mock => mock.mockClear());
  mocks.deleteMany.mockReset().mockResolvedValue({ count: 1 });
  mocks.count.mockReset();
  mocks.findMany.mockReset();
  mocks.requireUser.mockReset().mockResolvedValue(student);
  mocks.getCurrentUser.mockReset().mockResolvedValue(student);
  mocks.getCourseById.mockReset().mockImplementation(async (id: string) => [eece, math].find(course => course.id === id) ?? null);
});

describe("removeCourseFromMyCourses", () => {
  it("deletes only that user's row for that course", async () => {
    expect(await removeCourseFromMyCourses("student-1", eece.id)).toBe("removed");
    expect(mocks.deleteMany).toHaveBeenCalledWith({ where: { userId: "student-1", courseId: eece.id } });
    expect(mocks.logError).not.toHaveBeenCalled();
  });
  it("is harmless when the course is not in the list, the second time or ever", async () => {
    mocks.deleteMany.mockResolvedValue({ count: 0 });
    expect(await removeCourseFromMyCourses("student-1", eece.id)).toBe("not_in_list");
    expect(await removeCourseFromMyCourses("student-1", eece.id)).toBe("not_in_list");
    expect(mocks.logError).not.toHaveBeenCalled();
  });
  it("logs a failure with IDs and the error type only, and lets it through", async () => {
    mocks.deleteMany.mockRejectedValue(new TypeError("database down"));
    await expect(removeCourseFromMyCourses("student-1", eece.id)).rejects.toThrow("database down");
    expect(mocks.logError).toHaveBeenCalledWith("my_courses_remove_failed", { userId: "student-1", courseId: eece.id, errorType: "TypeError" }, expect.any(Error));
  });
});

describe("removeCourseAction", () => {
  it("uses the session's user, never one named in the form, and goes back to My Courses", async () => {
    expect(await redirectedTo(removeCourseAction(form({ courseId: eece.id, userId: "someone-else" })))).toBe(`/my-courses?removed=${eece.id}`);
    expect(mocks.requireUser).toHaveBeenCalledWith("/my-courses");
    expect(mocks.deleteMany).toHaveBeenCalledWith({ where: { userId: "student-1", courseId: eece.id } });
    expect(mocks.deleteMany).toHaveBeenCalledTimes(1);
  });
  it("goes back to the course page when removed from there, and does the same when it was not in the list", async () => {
    expect(await redirectedTo(removeCourseAction(form({ courseId: eece.id, from: "course" })))).toBe(`/courses/${eece.id}?removed=1`);
    expect(mocks.requireUser).toHaveBeenCalledWith(`/courses/${eece.id}`);
    mocks.deleteMany.mockResolvedValue({ count: 0 });
    expect(await redirectedTo(removeCourseAction(form({ courseId: eece.id, from: "course" })))).toBe(`/courses/${eece.id}?removed=1`);
  });
  it("treats any other 'from' as My Courses, so the form cannot send the student elsewhere", async () => {
    expect(await redirectedTo(removeCourseAction(form({ courseId: eece.id, from: "https://evil.example.com" })))).toBe(`/my-courses?removed=${eece.id}`);
  });
  it("sends a visitor to log in and removes nothing", async () => {
    mocks.requireUser.mockImplementation(async (next: string) => mocks.redirect(`/login?next=${encodeURIComponent(next)}`));
    expect(await redirectedTo(removeCourseAction(form({ courseId: eece.id, from: "course" })))).toBe(`/login?next=${encodeURIComponent(`/courses/${eece.id}`)}`);
    expect(mocks.deleteMany).not.toHaveBeenCalled();
  });
});

describe("the course page", () => {
  it("offers Remove next to the In My Courses state, named with the course", async () => {
    mocks.count.mockResolvedValue(1);
    const html = await coursePage();
    expect(html).toContain("In My Courses · Open My Courses");
    expect(html).toMatch(/<form[^>]*>[\s\S]*name="courseId" value="course-eece350"[\s\S]*name="from" value="course"[\s\S]*aria-label="Remove EECE350 from My Courses"[^>]*>Remove<\/button><\/form>/);
    expect(html).not.toContain("Add to My Courses");
  });
  it("offers no Remove when the course is not in My Courses, or to a visitor", async () => {
    mocks.count.mockResolvedValue(0);
    expect(await coursePage()).not.toContain("Remove");
    mocks.getCurrentUser.mockResolvedValue(null);
    expect(await coursePage()).not.toContain("Remove");
  });
  it("says the course was removed, with Add to My Courses back", async () => {
    mocks.count.mockResolvedValue(0);
    const html = await coursePage({ removed: "1" });
    expect(html).toMatch(/role="status"[^>]*>Removed EECE350 from My Courses\.</);
    expect(html).toContain("Add to My Courses");
  });
});

describe("My Courses", () => {
  beforeEach(() => {
    mocks.findMany.mockResolvedValue([{ course: eece }, { course: math }]);
  });
  it("offers Remove on each course, named with that course", async () => {
    const html = await myCourses();
    for (const course of [eece, math]) {
      expect(html).toContain(`name="courseId" value="${course.id}"`);
      expect(html).toContain(`aria-label="Remove ${course.code} from My Courses"`);
    }
    expect(html.match(/>Remove<\/button>/g)).toHaveLength(2);
  });
  it("offers no Remove when the list is empty", async () => {
    mocks.findMany.mockResolvedValue([]);
    expect(await myCourses()).not.toContain("Remove");
  });
  it("says which course was removed, with a way to add it back, looking the course up rather than trusting the address", async () => {
    mocks.findMany.mockResolvedValue([{ course: math }]);
    const html = await myCourses({ removed: eece.id });
    expect(mocks.getCourseById).toHaveBeenCalledWith(eece.id);
    expect(html).toMatch(/role="status"[^>]*><p>Removed EECE350 from My Courses\.<\/p>/);
    expect(html).toContain('aria-label="Add EECE350 back to My Courses"');
  });
  it("shows no notice for an unknown course in the address", async () => {
    expect(await myCourses({ removed: "<script>alert(1)</script>" })).not.toContain("Removed");
  });
});
