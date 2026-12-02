import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

// Task 2, change C2, against a real database: POST /api/submissions decides by the session's role only. A student's file
// stays PENDING whatever the form says; an admin's is published directly, so it never waits in the review queue for the
// admin to approve it. Only the session is faked; everything created here is deleted afterwards.
const { getCurrentUser } = vi.hoisted(() => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/auth", async original => ({ ...(await original<typeof import("@/lib/auth")>()), getCurrentUser }));

import { POST } from "@/app/api/submissions/route";
import { db } from "@/lib/db";
import { listPendingSubmissions } from "@/lib/submissions";

const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const faculty = { id: `it-t2-faculty-${stamp}`, code: `T2F${stamp}`.toUpperCase().slice(0, 20), name: "Task 2 Faculty" };
const course = { id: `it-t2-course-${stamp}`, code: `T2C${stamp}`.toUpperCase().slice(0, 20), name: "Task 2 Course", facultyId: faculty.id };
const student = { id: `it-t2-student-${stamp}`, email: `it-t2-student-${stamp}@task2.test`, name: "Task 2 Student", passwordHash: "x", role: "STUDENT" as const };
const admin = { id: `it-t2-admin-${stamp}`, email: `it-t2-admin-${stamp}@task2.test`, name: "Task 2 Admin", passwordHash: "x", role: "ADMIN" as const };
const pdf = Buffer.from("%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n");
let root: string;
const originalRoot = process.env.FILE_STORAGE_ROOT;

function post(fields: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries({ courseId: course.id, ...fields })) form.set(name, value);
  form.set("file", new File([pdf], "notes.pdf", { type: "application/pdf" }));
  return POST(new Request("http://localhost/api/submissions", { method: "POST", body: form }));
}
const fileTitled = (title: string) => db.courseFile.findFirstOrThrow({ where: { courseId: course.id, title } });

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "upcomer-task2-"));
  process.env.FILE_STORAGE_ROOT = root;
  await db.faculty.create({ data: faculty });
  await db.course.create({ data: course });
  await db.user.createMany({ data: [student, admin] });
});
afterAll(async () => {
  try {
    // Deleting the course deletes its files.
    await db.course.deleteMany({ where: { id: course.id } });
    await db.faculty.deleteMany({ where: { id: faculty.id } });
    await db.user.deleteMany({ where: { id: { in: [student.id, admin.id] } } });
  } finally {
    await db.$disconnect();
    await rm(root, { recursive: true, force: true });
    if (originalRoot === undefined) delete process.env.FILE_STORAGE_ROOT;
    else process.env.FILE_STORAGE_ROOT = originalRoot;
  }
});

describe("who can publish through POST /api/submissions", () => {
  it("keeps a student's file PENDING and in the review queue, even when the form asks to publish it", async () => {
    getCurrentUser.mockResolvedValue({ id: student.id, role: "STUDENT" });
    const title = `Student notes ${stamp}`;
    const response = await post({ category: "MATERIAL", title, status: "PUBLISHED", role: "ADMIN", submittedById: admin.id });
    expect(response.headers.get("location")).toBe("/my-submissions?submitted=1");
    const saved = await fileTitled(title);
    expect(saved).toMatchObject({ status: "PENDING", submittedById: student.id, reviewedAt: null });
    expect((await listPendingSubmissions()).map(file => file.id)).toContain(saved.id);
  });
  it("publishes an admin's file directly, with no submitter, so it never enters the review queue", async () => {
    getCurrentUser.mockResolvedValue({ id: admin.id, role: "ADMIN" });
    const title = `Admin notes ${stamp}`;
    const response = await post({ category: "MATERIAL", title });
    expect(response.headers.get("location")).toBe(`/courses/${course.id}/materials`);
    const saved = await fileTitled(title);
    expect(saved).toMatchObject({ status: "PUBLISHED", submittedById: null });
    expect((await listPendingSubmissions()).map(file => file.id)).not.toContain(saved.id);
  });
});
