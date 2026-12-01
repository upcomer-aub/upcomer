import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { fillMissingSourceRegions } from "@/lib/question-preview-backfill";
import { readQuestionRegions } from "@/lib/question-preview";
import { parseArgs } from "@/scripts/backfill-question-previews";
import { layoutPdf } from "./fixtures/layout-pdf";

// The screenshot backfill on the real database: one course, one stored exam PDF, questions saved without regions.
// Every run here is limited to this course, so no other data is read or written.
const stamp = `qpb-${Date.now().toString(36)}`;
const facultyId = `${stamp}-faculty`;
const courseId = `${stamp}-course`;
const fileId = `${stamp}-paper`;
let root: string;
const originalRoot = process.env.FILE_STORAGE_ROOT;

const excludedRegion = { page: 1, left: 10, top: 10, right: 20, bottom: 20 };
const texts = ["1. Define a socket.", "2. What is the difference between TCP and UDP?", "3. Explain the TCP three-way handshake."];
const stateOf = () => db.question.findMany({
  where: { fileId }, orderBy: { number: "asc" },
  select: { id: true, number: true, text: true, sourceRegions: true, textCorrectedAt: true, excludedFromBank: true, groupId: true, updatedAt: true },
});

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "upcomer-previews-"));
  process.env.FILE_STORAGE_ROOT = root;
  await writeFile(path.join(root, `${fileId}.pdf`), Buffer.from(layoutPdf([texts.map((text, index) => ({ x: 72, y: 700 - index * 120, text }))])));
  await db.faculty.create({ data: { id: facultyId, code: stamp.toUpperCase(), name: "Preview test faculty" } });
  await db.course.create({ data: { id: courseId, code: `QP${Date.now().toString(36)}`.toUpperCase(), name: "Preview test course", facultyId } });
  await db.courseFile.create({ data: {
    id: fileId, courseId, title: "Final", year: 2025, category: "EXAM", status: "PUBLISHED",
    originalFileName: "final.pdf", storageKey: `${fileId}.pdf`, mimeType: "application/pdf",
    questions: { create: [
      ...texts.map((text, index) => ({ number: index + 1, text })),
      // Not in the PDF (like a seed question), and one an admin corrected: both stay as text.
      { number: 4, text: "4. What is a binary search tree?" },
      { number: 5, text: "5. Corrected by an admin.", textCorrectedAt: new Date() },
      // Excluded by an admin, with a region from earlier: never written, even by a refresh.
      { number: 6, text: "6. Excluded by an admin.", excludedFromBank: true, sourceRegions: [excludedRegion] },
    ] },
  } });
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

type Row = Awaited<ReturnType<typeof stateOf>>[number];
// Everything but the regions, which a run must never change.
const unchanged = (rows: Row[]) => rows.map(({ id, number, text, textCorrectedAt, excludedFromBank, groupId, updatedAt }) => ({ id, number, text, textCorrectedAt, excludedFromBank, groupId, updatedAt }));

describe("question screenshot backfill", () => {
  it("parses --apply and --course, and is a dry run by default", () => {
    expect(parseArgs([])).toEqual({ apply: false });
    expect(parseArgs(["--apply", "--course=course-eece350"])).toEqual({ apply: true, courseId: "course-eece350" });
    expect(parseArgs(["--refresh"])).toEqual({ apply: false, refresh: true });
  });

  it("a dry run counts what it would fill and writes nothing", async () => {
    const before = await stateOf();
    expect(await fillMissingSourceRegions({ courseId })).toEqual({
      files: 1, filled: 3, alreadyHad: 0, unchanged: 0, corrected: 1, excluded: 1, noBounds: 0, noMatch: 1, fileMissing: 0, unreadable: 0,
    });
    expect(await stateOf()).toEqual(before);
  });

  it("--apply fills only the empty regions, without changing text, IDs, groups or updatedAt; a second run changes nothing", async () => {
    const before = await stateOf();
    expect(await fillMissingSourceRegions({ apply: true, courseId })).toMatchObject({ filled: 3, noMatch: 1, corrected: 1 });
    const after = await stateOf();
    expect(unchanged(after)).toEqual(unchanged(before));
    expect(after.map(question => readQuestionRegions(question.sourceRegions).length)).toEqual([1, 1, 1, 0, 0, 1]);
    // Each region is on page 1 and above the next question's line.
    const regions = after.slice(0, 3).map(question => readQuestionRegions(question.sourceRegions)[0]);
    expect(regions.every(region => region.page === 1)).toBe(true);
    expect(regions[0].bottom).toBeLessThan(regions[1].top);
    expect(regions[1].bottom).toBeLessThan(regions[2].top);

    expect(await fillMissingSourceRegions({ apply: true, courseId })).toMatchObject({ filled: 0, alreadyHad: 3, noMatch: 1, corrected: 1 });
    expect(await stateOf()).toEqual(after);
  });

  it("--refresh recomputes regions set earlier, and only where they changed; corrected and excluded questions are untouched", async () => {
    const fresh = await stateOf();
    // An old, narrow crop from before the region rules changed.
    await db.$executeRaw`UPDATE "Question" SET "sourceRegions" = ${JSON.stringify([{ page: 1, left: 72, top: 80, right: 100, bottom: 90 }])}::jsonb WHERE "id" = ${fresh[0].id}`;
    const before = await stateOf();

    expect(await fillMissingSourceRegions({ refresh: true, courseId })).toMatchObject({ filled: 1, unchanged: 2, noMatch: 1, corrected: 1, excluded: 1, alreadyHad: 0 });
    expect(await stateOf()).toEqual(before);
    // Without --refresh it is left alone: it isn't empty.
    expect(await fillMissingSourceRegions({ apply: true, courseId })).toMatchObject({ filled: 0, alreadyHad: 3 });

    expect(await fillMissingSourceRegions({ apply: true, refresh: true, courseId })).toMatchObject({ filled: 1, unchanged: 2 });
    const after = await stateOf();
    expect(unchanged(after)).toEqual(unchanged(before));
    expect(after.map(question => question.sourceRegions)).toEqual(fresh.map(question => question.sourceRegions));
    expect(after[5].sourceRegions).toEqual([excludedRegion]);

    expect(await fillMissingSourceRegions({ apply: true, refresh: true, courseId })).toMatchObject({ filled: 0, unchanged: 3 });
    expect(await stateOf()).toEqual(after);
  });

  it("counts a missing PDF instead of failing", async () => {
    await db.question.update({ where: { fileId_number: { fileId, number: 1 } }, data: { sourceRegions: [] } });
    await db.courseFile.update({ where: { id: fileId }, data: { storageKey: `${fileId}-gone.pdf` } });
    expect(await fillMissingSourceRegions({ courseId })).toMatchObject({ fileMissing: 2, filled: 0 });
  });
});
