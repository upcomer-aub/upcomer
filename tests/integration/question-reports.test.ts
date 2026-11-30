import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { getConsolidatedExam } from "@/lib/consolidated-exam";
import { rebuildQuestionBank } from "@/lib/question-bank";
import { closeReportGroup, getOpenReportedGroupIds, getReportQueue, reportQuestion } from "@/lib/question-reports";
import { resetRateLimits } from "@/lib/rate-limit";

// Fix list S1: an admin resolves or dismisses a reported question, and its student can report it again.
// Real database and report services; everything created here is removed afterwards.
const stamp = `qrs1-${Date.now().toString(36)}`;
const facultyId = `${stamp}-faculty`;
const studentId = `${stamp}-student`;
const adminId = `${stamp}-admin`;
const courses: string[] = [];

async function reportedGroup() {
  const courseId = `${stamp}-course-${courses.length}`;
  await db.course.create({ data: { id: courseId, code: `QR${courses.length}${Date.now().toString(36)}`.toUpperCase(), name: "Report test course", facultyId } });
  courses.push(courseId);
  await db.courseFile.create({ data: {
    id: `${courseId}-paper`, courseId, title: "Final", year: 2025, category: "EXAM", status: "PUBLISHED",
    originalFileName: "fixture.pdf", storageKey: "fixture.pdf", mimeType: "application/pdf",
    questions: { create: [{ number: 1, text: "What is the difference between TCP and UDP?" }] },
  } });
  expect(await rebuildQuestionBank(courseId)).toMatchObject({ ok: true, groupCount: 1 });
  return { courseId, groupId: (await getConsolidatedExam(courseId)).questions[0].id };
}

const queuedFor = async (groupId: string) => (await getReportQueue()).items.find(item => item.groupId === groupId);

beforeAll(async () => {
  await db.faculty.create({ data: { id: facultyId, code: stamp.toUpperCase(), name: "Report test faculty" } });
  await db.user.createMany({ data: [
    { id: studentId, email: `${studentId}@reports.test`, name: "Report test student", passwordHash: "unused" },
    { id: adminId, email: `${adminId}@reports.test`, name: "Report test admin", passwordHash: "unused", role: "ADMIN" },
  ] });
});
beforeEach(() => resetRateLimits());
afterAll(async () => {
  try {
    await db.course.deleteMany({ where: { id: { in: courses } } });
    await db.user.deleteMany({ where: { id: { in: [studentId, adminId] } } });
    await db.faculty.deleteMany({ where: { id: facultyId } });
  } finally { await db.$disconnect(); }
});

describe("closing question reports (fix list S1)", () => {
  it("resolves a question's reports: they leave the queue, and the student can report the question again", async () => {
    const { courseId, groupId } = await reportedGroup();
    expect(await getOpenReportedGroupIds(studentId, courseId)).toEqual(new Set());
    expect(await reportQuestion(studentId, { groupId, reason: "WRONG_TEXT" })).toMatchObject({ ok: true });
    expect(await getOpenReportedGroupIds(studentId, courseId)).toEqual(new Set([groupId]));
    expect(await reportQuestion(studentId, { groupId, reason: "WRONG_TEXT" })).toEqual({ ok: false, error: "duplicate" });
    const item = await queuedFor(groupId);
    expect(item?.questionId).toEqual(expect.any(String));

    expect(await closeReportGroup(adminId, { decision: "resolve", groupId })).toEqual({ ok: true, decision: "resolve", closed: 1 });
    expect(await queuedFor(groupId)).toBeUndefined();
    expect(await getOpenReportedGroupIds(studentId, courseId)).toEqual(new Set());
    const closed = await db.questionReport.findMany({ where: { groupId }, select: { status: true, closedById: true, closedAt: true } });
    expect(closed).toEqual([{ status: "RESOLVED", closedById: adminId, closedAt: expect.any(Date) }]);

    expect(await reportQuestion(studentId, { groupId, reason: "WRONG_GROUPING" })).toMatchObject({ ok: true });
    expect(await queuedFor(groupId)).toBeDefined();
  });

  it("dismisses by report ID, and a second close of the same reports finds nothing open", async () => {
    const { groupId } = await reportedGroup();
    const report = await reportQuestion(studentId, { groupId, reason: "OTHER" });
    if (!report.ok) throw new Error(report.error);
    expect(await closeReportGroup(adminId, { decision: "dismiss", reportIds: [report.reportId] })).toEqual({ ok: true, decision: "dismiss", closed: 1 });
    expect((await db.questionReport.findUniqueOrThrow({ where: { id: report.reportId } })).status).toBe("DISMISSED");
    expect(await closeReportGroup(adminId, { decision: "resolve", reportIds: [report.reportId] })).toEqual({ ok: false, error: "not_found" });
    expect(await closeReportGroup(adminId, { decision: "resolve", groupId })).toEqual({ ok: false, error: "not_found" });
  });
});
