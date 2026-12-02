import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { fillMissingExamTypes } from "@/lib/exam-type-backfill";
import { parseArgs } from "@/scripts/backfill-exam-types";
import { linesPdf } from "./fixtures/layout-pdf";

// The exam type backfill on the real database: one course of its own, its stored PDFs in a temporary folder. Every run is
// limited to this course. The database is shared with a site that may still run older code, which can't read Exam 1 or
// Exam 2, so only Final and Midterm are ever written here (Exam 1 and Exam 2 detection is covered by the unit tests), and
// everything is deleted at the end.
const stamp = `etb-${Date.now().toString(36)}`;
const facultyId = `${stamp}-faculty`;
const courseId = `${stamp}-course`;
let root: string;
const originalRoot = process.env.FILE_STORAGE_ROOT;

type Paper = { id: string; name: string; examType: "FINAL" | "QUIZ" | "OTHER" | null; pages?: string[][]; category?: "EXAM" | "MATERIAL" };
const papers: Paper[] = [
  // Detected from the file name.
  { id: `${stamp}-by-name`, name: "EECE350_Final_2024.pdf", examType: null },
  // Detected from the first page, replacing Quiz.
  { id: `${stamp}-by-text`, name: "scan_0001.pdf", examType: "QUIZ", pages: [["American University of Beirut", "EECE 350 Midterm Exam", "1. Define latency."]] },
  // Nothing to go on: stays unknown, as it was.
  { id: `${stamp}-unknown`, name: "scan_0002.pdf", examType: "OTHER", pages: [["1. Define jitter."]] },
  // Its file is gone: counted, and stays as it was.
  { id: `${stamp}-missing`, name: "scan_0003.pdf", examType: null },
  // Already has one of the four types: never read.
  { id: `${stamp}-typed`, name: "Midterm.pdf", examType: "FINAL", pages: [["Midterm"]] },
  // A material has no type: never read.
  { id: `${stamp}-material`, name: "final-notes.pdf", examType: null, category: "MATERIAL", pages: [["Final notes"]] },
];
const types = async () => Object.fromEntries((await db.courseFile.findMany({ where: { courseId }, select: { id: true, examType: true, updatedAt: true } })).map(file => [file.id, file.examType]));

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "upcomer-exam-types-"));
  process.env.FILE_STORAGE_ROOT = root;
  await db.faculty.create({ data: { id: facultyId, code: stamp.toUpperCase(), name: "Exam type test faculty" } });
  await db.course.create({ data: { id: courseId, code: `ET${Date.now().toString(36)}`.toUpperCase(), name: "Exam type test course", facultyId } });
  for (const paper of papers) {
    if (paper.pages || paper.id.endsWith("by-name")) await writeFile(path.join(root, `${paper.id}.pdf`), Buffer.from(linesPdf(paper.pages ?? [["1. Define a socket."]])));
    await db.courseFile.create({ data: {
      id: paper.id, courseId, title: `Paper ${paper.id}`, category: paper.category ?? "EXAM", status: "PUBLISHED", examType: paper.examType,
      originalFileName: paper.name, storageKey: `${paper.id}.pdf`, mimeType: "application/pdf",
    } });
  }
});
afterAll(async () => {
  try {
    await db.course.deleteMany({ where: { id: courseId } });
    await db.faculty.deleteMany({ where: { id: facultyId } });
  } finally {
    await db.$disconnect();
    await rm(root, { recursive: true, force: true });
    if (originalRoot === undefined) delete process.env.FILE_STORAGE_ROOT;
    else process.env.FILE_STORAGE_ROOT = originalRoot;
  }
});

describe("exam type backfill", () => {
  it("reads --apply and --course", () => {
    expect(parseArgs([])).toEqual({ apply: false });
    expect(parseArgs(["--apply", "--course=course-a"])).toEqual({ apply: true, courseId: "course-a" });
  });

  it("a dry run counts what it would set and writes nothing", async () => {
    const before = await types();
    const { counts, unknown } = await fillMissingExamTypes({ courseId });
    expect(counts).toEqual({
      checked: 4, detected: { EXAM_1: 0, EXAM_2: 0, MIDTERM: 1, FINAL: 1 }, fromFileName: 1, fromText: 1, unknown: 2, fileMissing: 1, updated: 0,
    });
    expect(unknown.map(file => file.id).sort()).toEqual([`${stamp}-missing`, `${stamp}-unknown`]);
    expect(await types()).toEqual(before);
  });

  it("--apply sets only the detected papers, and a second run finds nothing more to set", async () => {
    const { counts } = await fillMissingExamTypes({ courseId, apply: true });
    expect(counts.updated).toBe(2);
    expect(await types()).toEqual({
      [`${stamp}-by-name`]: "FINAL", [`${stamp}-by-text`]: "MIDTERM",
      [`${stamp}-unknown`]: "OTHER", [`${stamp}-missing`]: null,
      [`${stamp}-typed`]: "FINAL", [`${stamp}-material`]: null,
    });
    const again = await fillMissingExamTypes({ courseId, apply: true });
    expect(again.counts).toMatchObject({ checked: 2, updated: 0, unknown: 2 });
  });

  it("never overwrites a type an admin set meanwhile", async () => {
    await db.courseFile.update({ where: { id: `${stamp}-by-name` }, data: { examType: null } });
    await writeFile(path.join(root, `${stamp}-unknown.pdf`), Buffer.from(linesPdf([["Final Exam"]])));
    // As if an admin set the type between the read and the write: the write is skipped for it.
    const original = db.courseFile.updateMany.bind(db.courseFile);
    let raced = false;
    (db.courseFile as { updateMany: unknown }).updateMany = async (args: Parameters<typeof original>[0]) => {
      if (!raced && args.where?.id === `${stamp}-by-name`) {
        raced = true;
        await db.courseFile.update({ where: { id: `${stamp}-by-name` }, data: { examType: "MIDTERM" } });
      }
      return original(args);
    };
    try {
      const { counts } = await fillMissingExamTypes({ courseId, apply: true });
      expect(counts.updated).toBe(1);
    } finally {
      (db.courseFile as { updateMany: unknown }).updateMany = original;
    }
    expect(await types()).toMatchObject({ [`${stamp}-by-name`]: "MIDTERM", [`${stamp}-unknown`]: "FINAL" });
  });
});
