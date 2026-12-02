import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// Task 2, change C2: no one approves their own work. An admin's content is published directly; the review queue only
// ever gets students' files. Only the session's role decides: a student's post stays PENDING whatever the form says.
const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(), requireUser: vi.fn(), saveSubmission: vi.fn(), saveUpload: vi.fn(), processExamFile: vi.fn(),
  getUploadOptions: vi.fn(), getTermOptions: vi.fn(), getMyCourses: vi.fn(),
  redirect: vi.fn((url: string) => { throw new Error(`NEXT_REDIRECT ${url}`); }),
}));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect, notFound: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.getCurrentUser, requireUser: mocks.requireUser }));
vi.mock("@/lib/exam-processing", () => ({ processExamFile: mocks.processExamFile }));
vi.mock("@/lib/submissions", async original => ({ ...await original<typeof import("@/lib/submissions")>(), saveSubmission: mocks.saveSubmission }));
vi.mock("@/lib/uploads", async original => ({ ...await original<typeof import("@/lib/uploads")>(), saveUpload: mocks.saveUpload, getUploadOptions: mocks.getUploadOptions }));
vi.mock("@/lib/file-metadata", async original => ({ ...await original<typeof import("@/lib/file-metadata")>(), getTermOptions: mocks.getTermOptions }));
vi.mock("@/lib/my-courses", () => ({ getMyCourses: mocks.getMyCourses }));
import { POST } from "@/app/api/submissions/route";
import MyCoursesPage from "@/app/my-courses/page";
import SubmitPage from "@/app/submit/page";

const student = { id: "student-a", role: "STUDENT" };
const admin = { id: "admin-a", role: "ADMIN" };
const pdf = Buffer.from("%PDF-1.4\nexample");
function post(fields: Record<string, string> = {}) {
  const form = new FormData();
  // An exam needs its type (Exam 1, Exam 2, Midterm or Final).
  for (const [name, value] of Object.entries({ category: "EXAM", courseId: "course-a", title: "Final", examType: "FINAL", ...fields })) form.set(name, value);
  form.set("file", new File([pdf], "final.pdf"));
  return POST(new Request("http://localhost/api/submissions", { method: "POST", body: form }));
}
const location = (response: Response) => response.headers.get("location");

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const mock of Object.values(mocks)) if (mock !== mocks.redirect) mock.mockReset();
  mocks.redirect.mockClear();
  mocks.saveSubmission.mockResolvedValue({ id: "file-new" });
  mocks.saveUpload.mockImplementation(async input => ({ id: "file-new", courseId: input.courseId, category: input.category }));
  mocks.processExamFile.mockResolvedValue({ ok: true, runId: "run-1", questionCount: 3 });
  mocks.getUploadOptions.mockResolvedValue([{ id: "course-a", code: "EECE350", name: "Computer Networks", professors: [] }]);
  mocks.getTermOptions.mockResolvedValue([]);
  mocks.getMyCourses.mockResolvedValue([]);
});

describe("POST /api/submissions decides by the session's role only", () => {
  it("keeps a student's file PENDING for review, even when the form claims to publish it or to be an admin", async () => {
    mocks.getCurrentUser.mockResolvedValue(student);
    const response = await post({ status: "PUBLISHED", role: "ADMIN", submittedById: "", userId: "admin-a" });
    expect(location(response)).toBe("/my-submissions?submitted=1");
    expect(mocks.saveSubmission).toHaveBeenCalledTimes(1);
    expect(mocks.saveSubmission.mock.calls[0][0]).toBe("student-a");
    expect(mocks.saveSubmission.mock.calls[0][1]).not.toHaveProperty("status");
    expect(mocks.saveUpload).not.toHaveBeenCalled();
    expect(mocks.processExamFile).not.toHaveBeenCalled();
  });
  it("publishes an admin's exam directly, like an admin upload, and processes it", async () => {
    mocks.getCurrentUser.mockResolvedValue(admin);
    const response = await post();
    expect(mocks.saveSubmission).not.toHaveBeenCalled();
    // No submission argument: saveUpload then stores the file as PUBLISHED with no submitter.
    expect(mocks.saveUpload).toHaveBeenCalledTimes(1);
    expect(mocks.saveUpload.mock.calls[0]).toHaveLength(1);
    expect(mocks.processExamFile).toHaveBeenCalledWith("file-new");
    expect(location(response)).toBe("/courses/course-a/exams");
  });
  it("publishes an admin's material without processing and answers the form's script with JSON", async () => {
    mocks.getCurrentUser.mockResolvedValue(admin);
    const form = new FormData();
    for (const [name, value] of Object.entries({ category: "MATERIAL", courseId: "course-a", title: "Notes" })) form.set(name, value);
    form.set("file", new File([pdf], "notes.pdf"));
    const response = await POST(new Request("http://localhost/api/submissions", { method: "POST", body: form, headers: { Accept: "application/json" } }));
    expect(await response.json()).toEqual({ ok: true, location: "/courses/course-a/materials" });
    expect(mocks.processExamFile).not.toHaveBeenCalled();
  });
});

describe("the submit page", () => {
  it("sends an admin to the admin upload page for the same course and category", async () => {
    mocks.requireUser.mockResolvedValue(admin);
    await expect(SubmitPage({ searchParams: Promise.resolve({ courseId: "course-a", category: "MATERIAL" }) })).rejects.toThrow("NEXT_REDIRECT /admin/uploads/materials?courseId=course-a");
    await expect(SubmitPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_REDIRECT /admin/uploads/exams");
  });
  it("still shows the review form to a student", async () => {
    mocks.requireUser.mockResolvedValue(student);
    const html = renderToStaticMarkup(await SubmitPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("An admin reviews it before other students can see it.");
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});

describe("My Courses", () => {
  it("offers a student the review form", async () => {
    mocks.requireUser.mockResolvedValue(student);
    const html = renderToStaticMarkup(await MyCoursesPage());
    expect(html).toContain('href="/submit"');
    expect(html).toContain('href="/my-submissions"');
  });
  it("offers an admin the upload pages instead, never the review form", async () => {
    mocks.requireUser.mockResolvedValue(admin);
    const html = renderToStaticMarkup(await MyCoursesPage());
    expect(html).toContain('href="/admin/uploads"');
    // Not named just "Admin": the header already has a link with that exact name.
    expect(html).toContain('href="/admin">Admin home</a>');
    expect(html).not.toContain('href="/submit"');
    expect(html).toContain("published to the course straight away");
  });
});
