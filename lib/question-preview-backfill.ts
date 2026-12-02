import { FileCategory, FileStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { ExtractionError, isPageFurniture, readExamBlocks } from "@/lib/exam-extraction";
import { FileUnavailableError, getOriginalFile } from "@/lib/files";
import { logError } from "@/lib/logger";
import { pdfQuestionRegions, readQuestionRegions, type LayoutBlock, type PdfQuestionRegion } from "@/lib/question-preview";
import { trimQuestionRegions } from "@/lib/question-regions";

// Screenshot regions for questions that were saved without them: before every question got one, from the seed, or kept
// by the AI pipeline from an earlier run. The PDF's layout is read again and each question is found in it by its text.
// With refresh, the regions that were set automatically are recomputed too (after the region rules changed).
// Only the sourceRegions column is written: the text, IDs, groups, progress and updatedAt never change.

// Letters and digits only, so spacing, punctuation and line breaks don't decide a match.
const squash = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
// A shorter text could match in many places, so it is left to the text fallback.
const MIN_MATCH_LENGTH = 8;
// When the whole text isn't found (the stored text was tidied), its start and end are, this far apart at most.
const HEAD = 40;
const TAIL = 25;

// The blocks each stored question came from, found by its text in the page text. Questions are looked for in order, each
// from where the previous one ended, so a question repeated in the paper is matched to its own occurrence.
export function locateQuestions(blocks: LayoutBlock[], questions: Array<{ id: string; text: string }>, isFurniture = isPageFurniture) {
  const content = blocks.filter(block => !isFurniture(block.text));
  let page = "";
  const owner: number[] = [];
  content.forEach((block, index) => {
    const text = squash(block.text);
    page += text;
    for (let char = 0; char < text.length; char++) owner.push(index);
  });
  const found = new Map<string, string[]>();
  let cursor = 0;
  const find = (needle: string) => {
    const at = page.indexOf(needle, cursor);
    return at >= 0 ? at : page.indexOf(needle);
  };
  for (const question of questions) {
    const needle = squash(question.text);
    if (needle.length < MIN_MATCH_LENGTH) continue;
    let start = find(needle);
    let end = start + needle.length;
    if (start < 0 && needle.length > HEAD + TAIL) {
      start = find(needle.slice(0, HEAD));
      const tail = start < 0 ? -1 : page.indexOf(needle.slice(-TAIL), start + HEAD);
      end = tail + TAIL;
      if (tail < 0 || end - start > needle.length * 1.5 + 20) start = -1;
    }
    if (start < 0) continue;
    found.set(question.id, [...new Set(owner.slice(start, end))].map(index => content[index].id));
    cursor = end;
  }
  return found;
}

export type BackfillCounts = {
  files: number;
  // Questions given regions, new or (with refresh) changed; in a dry run, those that would be.
  filled: number;
  // Not refreshing: questions that already had regions, left alone.
  alreadyHad: number;
  // Refreshing: questions whose recomputed regions are the ones they have.
  unchanged: number;
  // Shown as text on purpose: an admin corrected them, and the PDF shows the uncorrected original.
  corrected: number;
  // Not shown to students, so left alone.
  excluded: number;
  // A scanned page, or lines with no position: nothing to screenshot.
  noBounds: number;
  // The question's text wasn't found in its PDF (for example seed questions that aren't in the fixture file). With
  // refresh, a question that had regions keeps them.
  noMatch: number;
  fileMissing: number;
  unreadable: number;
};

const emptyCounts = (): BackfillCounts => ({ files: 0, filled: 0, alreadyHad: 0, unchanged: 0, corrected: 0, excluded: 0, noBounds: 0, noMatch: 0, fileMissing: 0, unreadable: 0 });

// Writes one question's regions, only while it still has none and is not corrected. Parameterised (tagged template).
async function writeRegions(questionId: string, regions: PdfQuestionRegion[]) {
  return db.$executeRaw`UPDATE "Question" SET "sourceRegions" = ${JSON.stringify(regions)}::jsonb
    WHERE "id" = ${questionId} AND "textCorrectedAt" IS NULL
      AND ("sourceRegions" IS NULL OR "sourceRegions" = 'null'::jsonb OR "sourceRegions" = '[]'::jsonb)`;
}

// Postgres keeps jsonb keys in its own order, so regions are compared field by field, not as JSON text.
const sameRegions = (a: PdfQuestionRegion[], b: PdfQuestionRegion[]) => a.length === b.length
  && a.every((region, index) => (["page", "left", "top", "right", "bottom"] as const).every(key => region[key] === b[index][key]));

// Replaces one question's regions with recomputed ones, only while it is not corrected and not excluded (an admin may
// have changed it since it was read). Parameterised (tagged template); raw SQL leaves updatedAt alone.
async function replaceRegions(questionId: string, regions: PdfQuestionRegion[]) {
  return db.$executeRaw`UPDATE "Question" SET "sourceRegions" = ${JSON.stringify(regions)}::jsonb
    WHERE "id" = ${questionId} AND "textCorrectedAt" IS NULL AND "excludedFromBank" = false`;
}

// Fills the missing regions of published exam questions, for every course or one course. With refresh, the regions of
// every question that is not corrected or excluded are recomputed, and written where they changed. With apply false (a
// dry run) nothing is written and the counts say what would happen. Running it again changes nothing.
export async function fillMissingSourceRegions({ apply = false, refresh = false, courseId, userId }: {
  apply?: boolean; refresh?: boolean; courseId?: string; userId?: string;
} = {}) {
  const counts = emptyCounts();
  const files = await db.courseFile.findMany({
    where: { category: FileCategory.EXAM, status: FileStatus.PUBLISHED, mimeType: "application/pdf", ...(courseId && { courseId }), questions: { some: {} } },
    select: { id: true, questions: { select: { id: true, number: true, text: true, sourceRegions: true, textCorrectedAt: true, excludedFromBank: true }, orderBy: { number: "asc" } } },
    orderBy: { id: "asc" },
  });
  for (const file of files) {
    counts.files++;
    const missing = file.questions.filter(question => {
      if (question.textCorrectedAt) counts.corrected++;
      else if (question.excludedFromBank) counts.excluded++;
      else if (!refresh && readQuestionRegions(question.sourceRegions).length) counts.alreadyHad++;
      else return true;
      return false;
    });
    if (!missing.length) continue;
    let blocks;
    let bytes;
    try {
      bytes = (await getOriginalFile(file.id)).bytes;
      blocks = await readExamBlocks(bytes);
    } catch (error) {
      if (error instanceof FileUnavailableError) counts.fileMissing += missing.length;
      else if (error instanceof ExtractionError && error.reason === "no_text") counts.noBounds += missing.length;
      else counts.unreadable += missing.length;
      continue;
    }
    const located = locateQuestions(blocks, missing);
    const matched = missing.filter(question => located.has(question.id));
    counts.noMatch += missing.length - matched.length;
    const regions = await trimQuestionRegions(bytes, matched.map(question => pdfQuestionRegions(blocks, located.get(question.id)!, isPageFurniture)));
    for (const [index, question] of matched.entries()) {
      if (!regions[index].length) { counts.noBounds++; continue; }
      const had = readQuestionRegions(question.sourceRegions);
      if (had.length && sameRegions(had, regions[index])) { counts.unchanged++; continue; }
      if (!apply) { counts.filled++; continue; }
      counts.filled += await (had.length ? replaceRegions : writeRegions)(question.id, regions[index]);
    }
  }
  logError("question_previews_filled", {
    courseId, userId, apply: String(apply), refresh: String(refresh),
    ...Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, String(value)])),
  });
  return counts;
}

// After a processing run: the course's questions that still have no screenshot (for example ones the AI pipeline kept
// from an earlier run) get one. Best effort: a failure is logged and never fails the run.
export async function fillCourseSourceRegions(courseId: string) {
  try {
    await fillMissingSourceRegions({ apply: true, courseId });
  } catch (error) {
    logError("question_previews_fill_failed", { courseId, errorType: error instanceof Error ? error.name : "Unknown" }, error);
  }
}
