import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

// Task 2, change C3 (QA 5.1), against a real database and real PDFs: the review queue's question check reads the pending
// exams of one queue page (20) without saving anything, and after Publish the processing outcome is the real one. It also
// times one full queue page of 20 exams. Everything created here is deleted afterwards.
import { db } from "@/lib/db";
import { checkPendingExams, getProcessingOutcome } from "@/lib/exam-precheck";
import { getReviewQueue, REVIEW_PAGE_SIZE } from "@/lib/submission-review";
import { publishSubmission } from "@/lib/submissions";
import { FAILING_SAMPLES, SAMPLE_EXAMS, samplePdf } from "./fixtures/sample-exams";

const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const faculty = { id: `it-t2p-faculty-${stamp}`, code: `T2P${stamp}`.toUpperCase().slice(0, 20), name: "Precheck Faculty" };
const course = { id: `it-t2p-course-${stamp}`, code: `T2Q${stamp}`.toUpperCase().slice(0, 20), name: "Precheck Course", facultyId: faculty.id };
const student = { id: `it-t2p-student-${stamp}`, email: `it-t2p-${stamp}@task2.test`, name: "Precheck Student", passwordHash: "x" };
let root: string;
const originalRoot = process.env.FILE_STORAGE_ROOT;

// 18 typed papers with numbered questions, one image-only scan and one corrupt file: one full queue page of 20 exams.
const typed = Array.from({ length: REVIEW_PAGE_SIZE - FAILING_SAMPLES.length }, (_, index) => SAMPLE_EXAMS[index % SAMPLE_EXAMS.length]);
const files = [
  ...typed.map((exam, index) => ({ id: `${course.id}-typed-${index}`, bytes: samplePdf(exam), expected: { status: "found", count: exam.questions.length } })),
  ...FAILING_SAMPLES.map(sample => ({ id: `${course.id}-${sample.reason}`, bytes: sample.bytes, expected: { status: "none", reason: sample.reason } })),
];

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "upcomer-task2-precheck-"));
  process.env.FILE_STORAGE_ROOT = root;
  await mkdir(path.join(root, "exams"));
  await db.faculty.create({ data: faculty });
  await db.course.create({ data: course });
  await db.user.create({ data: student });
  // Dated long ago, so they are the oldest pending submissions: page 1 of the queue.
  for (const [index, file] of files.entries()) {
    const storageKey = `exams/${file.id}.pdf`;
    await writeFile(path.join(root, storageKey), file.bytes);
    await db.courseFile.create({ data: {
      id: file.id, courseId: course.id, title: `Precheck ${index}`, category: "EXAM", status: "PENDING", submittedById: student.id,
      originalFileName: "paper.pdf", storageKey, mimeType: "application/pdf", createdAt: new Date(Date.UTC(2000, 0, 1, 0, index)),
    } });
  }
});
afterAll(async () => {
  try {
    // Deleting the course deletes its files, their questions and processing runs.
    await db.course.deleteMany({ where: { id: course.id } });
    await db.faculty.deleteMany({ where: { id: faculty.id } });
    await db.user.deleteMany({ where: { id: student.id } });
  } finally {
    await db.$disconnect();
    await rm(root, { recursive: true, force: true });
    if (originalRoot === undefined) delete process.env.FILE_STORAGE_ROOT;
    else process.env.FILE_STORAGE_ROOT = originalRoot;
  }
});

describe("the question check on a full queue page of 20 exams", () => {
  it("finds each paper's numbered questions or the reason it has none, and saves nothing", async () => {
    const checks = await checkPendingExams(files.map(file => ({ id: file.id, category: "EXAM" as const })));
    for (const file of files) expect(checks.get(file.id)).toMatchObject(file.expected);
    const ids = files.map(file => file.id);
    expect(await db.fileProcessingRun.count({ where: { fileId: { in: ids } } })).toBe(0);
    expect(await db.question.count({ where: { fileId: { in: ids } } })).toBe(0);
    expect(await db.courseFile.count({ where: { id: { in: ids }, status: "PENDING" } })).toBe(files.length);
  });
  it("keeps the queue page (read the page, then check its exams) fast", async () => {
    const timings: number[] = [];
    for (let run = 0; run < 3; run++) {
      const started = performance.now();
      const { items } = await getReviewQueue(1);
      const checks = await checkPendingExams(items);
      timings.push(Math.round(performance.now() - started));
      expect(items.map(item => item.id)).toEqual(files.map(file => file.id));
      expect(checks.size).toBe(REVIEW_PAGE_SIZE);
    }
    // Printed for the Task 2 report; the bound only catches a pathological slowdown.
    console.info(`task2 review queue with ${REVIEW_PAGE_SIZE} exams: ${timings.join(" ms, ")} ms`);
    expect(Math.min(...timings)).toBeLessThan(5000);
  });
});

describe("the processing outcome after Publish", () => {
  it("is the real question count, or the real reason no questions were extracted", async () => {
    const good = files[0];
    expect(await publishSubmission(good.id)).toMatchObject({ ok: true });
    expect(await getProcessingOutcome(good.id)).toEqual({ ok: true, questionCount: typed[0].questions.length });
    const scan = files.find(file => "reason" in file.expected && file.expected.reason === "no_text")!;
    expect(await publishSubmission(scan.id)).toMatchObject({ ok: true });
    expect(await getProcessingOutcome(scan.id)).toEqual({ ok: false, reason: "no_text" });
  });
});
