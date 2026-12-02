import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Task 2, change C8 (US-07 acceptance test: "Given a course in My Courses, when removed, then it disappears from the list"),
// against a real database. The action removes only the logged-in student's row for that course: never another student's,
// never another course, and never the student's progress or learning data. Only the session and the redirect are faked;
// everything created here is deleted afterwards.
const mocks = vi.hoisted(() => ({ requireUser: vi.fn(), redirect: vi.fn((url: string) => { throw new Error(`NEXT_REDIRECT ${url}`); }) }));
vi.mock("@/lib/auth", async original => ({ ...(await original<typeof import("@/lib/auth")>()), requireUser: mocks.requireUser }));
vi.mock("next/navigation", async original => ({ ...(await original<typeof import("next/navigation")>()), redirect: mocks.redirect }));

import { db } from "@/lib/db";
import { getMyCourses } from "@/lib/my-courses";
import { removeCourseAction } from "@/lib/my-courses-actions";

const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const faculty = { id: `it-t2r-faculty-${stamp}`, code: `T2R${stamp}`.toUpperCase().slice(0, 20), name: "Remove Faculty" };
const courseA = { id: `it-t2r-a-${stamp}`, code: `T2A${stamp}`.toUpperCase().slice(0, 20), name: "Remove Course A", facultyId: faculty.id };
const courseB = { id: `it-t2r-b-${stamp}`, code: `T2B${stamp}`.toUpperCase().slice(0, 20), name: "Remove Course B", facultyId: faculty.id };
const student = { id: `it-t2r-student-${stamp}`, email: `it-t2r-student-${stamp}@task2.test`, name: "Remove Student", passwordHash: "x" };
const other = { id: `it-t2r-other-${stamp}`, email: `it-t2r-other-${stamp}@task2.test`, name: "Other Student", passwordHash: "x" };

const form = (fields: Record<string, string>) => { const data = new FormData(); for (const [k, v] of Object.entries(fields)) data.set(k, v); return data; };
const remove = (fields: Record<string, string>) => expect(removeCourseAction(form(fields))).rejects.toThrow("NEXT_REDIRECT");
const listed = async (userId: string) => (await getMyCourses(userId)).map(course => course.id).sort();
const progressOf = async (userId: string) => ({
  covered: await db.coveredTopic.count({ where: { userId } }),
  marks: await db.questionProgress.count({ where: { userId } }),
  learning: await db.learningEvent.count({ where: { userId } }),
});

beforeAll(async () => {
  await db.faculty.create({ data: faculty });
  await db.course.createMany({ data: [courseA, courseB] });
  await db.user.createMany({ data: [student, other] });
  await db.userCourse.createMany({ data: [
    { userId: student.id, courseId: courseA.id }, { userId: student.id, courseId: courseB.id }, { userId: other.id, courseId: courseA.id },
  ] });
  // The student's progress, marks and learning profile in course A.
  await db.coveredTopic.create({ data: { userId: student.id, courseId: courseA.id, topicKey: "tcp" } });
  await db.questionProgress.create({ data: { userId: student.id, courseId: courseA.id, sourceQuestionIds: [] } });
  await db.learningEvent.create({ data: {
    userId: student.id, courseId: courseA.id, source: "QUESTION_BANK", eventId: `ev-${stamp}`, targetKey: "q-1", topicKey: "tcp", topic: "TCP", correct: true,
  } });
});
afterAll(async () => {
  try {
    // Deleting the courses and users deletes their rows in My Courses, progress and learning data.
    await db.course.deleteMany({ where: { id: { in: [courseA.id, courseB.id] } } });
    await db.faculty.deleteMany({ where: { id: faculty.id } });
    await db.user.deleteMany({ where: { id: { in: [student.id, other.id] } } });
  } finally {
    await db.$disconnect();
  }
});

describe("removing a course from My Courses", () => {
  it("removes only the logged-in student's row for that course, whatever user the form names", async () => {
    mocks.requireUser.mockResolvedValue({ id: student.id, role: "STUDENT" });
    const before = await progressOf(student.id);
    await remove({ courseId: courseA.id, userId: other.id });
    expect(mocks.redirect).toHaveBeenLastCalledWith(`/my-courses?removed=${courseA.id}`);
    expect(await listed(student.id)).toEqual([courseB.id]);
    expect(await listed(other.id)).toEqual([courseA.id]);
    expect(await progressOf(student.id)).toEqual(before);
    expect(before).toEqual({ covered: 1, marks: 1, learning: 1 });
  });
  it("does nothing, and still answers normally, when the course is no longer in the list", async () => {
    mocks.requireUser.mockResolvedValue({ id: student.id, role: "STUDENT" });
    await remove({ courseId: courseA.id, from: "course" });
    expect(mocks.redirect).toHaveBeenLastCalledWith(`/courses/${courseA.id}?removed=1`);
    expect(await listed(student.id)).toEqual([courseB.id]);
    expect(await listed(other.id)).toEqual([courseA.id]);
  });
  it("can be added back, with the progress still there", async () => {
    await db.userCourse.create({ data: { userId: student.id, courseId: courseA.id } });
    expect(await listed(student.id)).toEqual([courseA.id, courseB.id].sort());
    expect(await progressOf(student.id)).toEqual({ covered: 1, marks: 1, learning: 1 });
  });
});
