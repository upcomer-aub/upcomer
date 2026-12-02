import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// Task 2, change C6: the course page offers "Add to My Courses" only when adding would do something. A course already in
// the student's My Courses shows that, with a link there; a visitor keeps the button (it asks for a login and comes back).
const mocks = vi.hoisted(() => ({ getCourseById: vi.fn(), getCurrentUser: vi.fn(), count: vi.fn(), logError: vi.fn() }));
vi.mock("@/lib/courses", () => ({ getCourseById: mocks.getCourseById }));
// Exam types: a course whose papers have no exam type has no "Which exam?" choice (its own tests: exam-type-choice.test.ts).
vi.mock("@/lib/exam-type-choice", async importOriginal => ({ ...(await importOriginal<typeof import("@/lib/exam-type-choice")>()), getExamTypeChoices: vi.fn(async () => []) }));
vi.mock("@/lib/my-courses-actions", () => ({ addCourseAction: vi.fn(), removeCourseAction: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/db", () => ({ db: { userCourse: { count: mocks.count } } }));
vi.mock("@/lib/logger", () => ({ logError: mocks.logError }));
import CoursePage from "@/app/courses/[courseId]/page";
import { isInMyCourses } from "@/lib/my-courses";

const course = { id: "course-a", code: "EECE350", name: "Computer Networks", faculty: { name: "Engineering" }, professors: [] };
const student = { id: "student-1", role: "STUDENT" };
const render = async () => renderToStaticMarkup(await CoursePage({ params: Promise.resolve({ courseId: course.id }) }));

beforeEach(() => {
  Object.values(mocks).forEach(mock => mock.mockReset());
  mocks.getCourseById.mockResolvedValue(course);
});

describe("Add to My Courses on the course page", () => {
  it("shows a student who already added the course that it is in My Courses, with no Add button", async () => {
    mocks.getCurrentUser.mockResolvedValue(student);
    mocks.count.mockResolvedValue(1);
    const html = await render();
    expect(mocks.count).toHaveBeenCalledWith({ where: { userId: "student-1", courseId: "course-a" } });
    expect(html).toContain("In My Courses");
    expect(html).toMatch(/role="status"[^>]*><a[^>]*href="\/my-courses"[^>]*>[\s\S]*In My Courses · Open My Courses<\/a>/);
    expect(html).not.toContain("Add to My Courses");
  });
  it("offers the button to a student who has not added it", async () => {
    mocks.getCurrentUser.mockResolvedValue(student);
    mocks.count.mockResolvedValue(0);
    expect(await render()).toMatch(/<form[^>]*>[\s\S]*Add to My Courses[\s\S]*<\/form>/);
  });
  it("keeps the button for a visitor, without reading anyone's courses", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    expect(await render()).toContain("Add to My Courses");
    expect(mocks.count).not.toHaveBeenCalled();
  });
  it("falls back to the button when the read fails, logging only IDs and the error type", async () => {
    mocks.getCurrentUser.mockResolvedValue(student);
    mocks.count.mockRejectedValue(new TypeError("database down"));
    expect(await render()).toContain("Add to My Courses");
    expect(mocks.logError).toHaveBeenCalledWith("my_courses_retrieval_failed", { userId: "student-1", courseId: "course-a", errorType: "TypeError" }, expect.any(Error));
  });
});

describe("isInMyCourses", () => {
  it("is true only when the student has the course", async () => {
    mocks.count.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    expect(await isInMyCourses("student-1", "course-a")).toBe(true);
    expect(await isInMyCourses("student-1", "course-b")).toBe(false);
  });
});
