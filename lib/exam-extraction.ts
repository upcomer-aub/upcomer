import { cleanExtractedQuestion, isExamBoilerplate, isInstructionHeading, isUsableQuestion } from "@/lib/question-content";
import { pdfQuestionRegions, type LayoutBlock, type PdfQuestionRegion } from "@/lib/question-preview";
import { trimQuestionRegions } from "@/lib/question-regions";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export type ExtractionReason = "no_text" | "no_questions" | "unreadable_pdf" | "unsupported_type";

export class ExtractionError extends Error {
  constructor(public reason: ExtractionReason) { super(reason); }
}

// A question starts with a printed number, Q-number, or "Question number".
// Some PDFs omit the space after the label. Require a letter in that case so a decimal such as "3.5 Mbps"
// or a time such as "1:20" in a wrapped question is never mistaken for another question.
const QUESTION_START = /^(?:Q(?:uestion)?\s*\d{1,3}\s*[.):]?|\(\d{1,3}\)|\d{1,3}[.):])(?:\s+\S|(?<=[.):])(?=\p{L})|$)/iu;

// Page furniture that is not part of any question: printed page numbers ("Page 1 of 2", "- 3 -") and the one-line
// watermark phone scanner apps stamp on a scanned page ("Scanned with CamScanner").
const PAGE_NUMBER = /^(?:page\s+\d{1,4}(?:\s*(?:of|\/)\s*\d{1,4})?|-\s*\d{1,4}\s*-)$/i;
const SCANNER_WATERMARK = /\b(?:scanned\s+(?:with|by|using)|camscanner|adobe\s+scan|genius\s+scan|microsoft\s+lens|office\s+lens|tapscanner)\b/i;
export const isPageFurniture = (line: string) =>
  PAGE_NUMBER.test(line) || (line.length <= 60 && !QUESTION_START.test(line) && SCANNER_WATERMARK.test(line));

// "Part B", "Section II: Problems", or a bare "Questions" end the question above them and are not part of any question.
const SECTION_HEADING = /^(?:(?:part|section)\s+(?:[a-z]|[ivx]{1,4}|\d{1,2})\s*(?:[:.(-].*)?|questions|problems|exercises)\s*:?$/i;
const questionNumber = (line: string) => Number(/^(?:Q(?:uestion)?\s*)?\(?(\d{1,3})/i.exec(line)?.[1]);

// Splits the lines of an exam into questions. Each question keeps the items its lines came from, so a caller that read
// the lines from a PDF knows which blocks (and where on the page) each question is (its screenshot).
function segmentQuestions<T>(items: T[], textOf: (item: T) => string) {
  type Question = { text: string; items: T[] };
  const questions: Question[] = [];
  // Numbered items under an "Instructions" heading are rules, not questions, once a section heading or numbering that
  // restarts at 1 shows the questions have begun. If neither comes, they were the questions after all.
  let held: Question[] | null = null;
  let current: Array<{ line: string; item: T }> = [];
  const close = () => {
    const text = cleanExtractedQuestion(current.map(entry => entry.line).join("\n"));
    if (isUsableQuestion({ text })) (held ?? questions).push({ text, items: current.map(entry => entry.item) });
    current = [];
  };
  for (const item of items) {
    const line = textOf(item).trim();
    if (!line) continue;
    if (isPageFurniture(line)) continue;
    if (isInstructionHeading(line)) {
      close();
      held ??= [];
    } else if (SECTION_HEADING.test(line)) {
      close();
      held = null;
    } else if (isExamBoilerplate(line)) {
      // A numbered rule must also end the preceding candidate; never attach its continuation to a real question.
      if (QUESTION_START.test(line)) close();
    } else if (QUESTION_START.test(line)) {
      close();
      if (held?.length && questionNumber(line) === 1) held = null;
      current = [{ line, item }];
    } else if (current.length) {
      current.push({ line, item });
    }
  }
  close();
  if (held) questions.push(...held);
  return questions;
}

export function questionsFromLines(lines: string[]) {
  return segmentQuestions(lines, line => line).map(question => question.text);
}

// The questions of a PDF's blocks, each with the IDs of the blocks it came from.
export function questionsFromBlocks(blocks: LayoutBlock[]) {
  return segmentQuestions(blocks, block => block.text).map(question => ({ text: question.text, blockIds: question.items.map(block => block.id) }));
}

export async function readExamBlocks(bytes: Uint8Array) {
  let task: ReturnType<typeof getDocument> | undefined;
  try {
    task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: true });
    const document = await task.promise;
    const blocks: Array<{ id: string; page: number; x: number; y: number; text: string; bounds?: PdfQuestionRegion; pageHeight: number; pageWidth: number }> = [];
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      const viewport = page.getViewport({ scale: 1 });
      const { items } = await page.getTextContent();
      let line = "";
      let x = 0;
      let y: number | undefined;
      let firstY = 0;
      let bounds: PdfQuestionRegion | undefined;
      const close = () => {
        const text = line.replaceAll("\u0000", "").trim();
        if (text) blocks.push({ id: `b${blocks.length + 1}`, page: number, x, y: firstY, text, bounds, pageHeight: viewport.height, pageWidth: viewport.width });
        line = "";
        bounds = undefined;
      };
      for (const item of items) {
        if (!("str" in item)) continue;
        const itemY = item.transform[5];
        if (line && y !== undefined && Math.abs(itemY - y) > 2) close();
        if (!line && item.str) {
          x = Math.round(item.transform[4]);
          firstY = Math.round(itemY);
        }
        if (item.str.trim() && item.width > 0) {
          const [a, b, c, d, originX, originY] = item.transform;
          const along = item.width / (Math.hypot(a, b) || 1);
          const up = Math.abs(item.height) / (Math.hypot(c, d) || 1);
          const corners = [[0, 0], [a * along, b * along], [c * up, d * up], [a * along + c * up, b * along + d * up]];
          const points = corners.map(([dx, dy]) => viewport.convertToViewportPoint(originX + dx, originY + dy));
          const xs = points.map(point => point[0]);
          const ys = points.map(point => point[1]);
          bounds = {
            page: number,
            left: Math.min(bounds?.left ?? Infinity, ...xs), top: Math.min(bounds?.top ?? Infinity, ...ys),
            right: Math.max(bounds?.right ?? -Infinity, ...xs), bottom: Math.max(bounds?.bottom ?? -Infinity, ...ys),
          };
        }
        if (item.str) line += `${line && !/\s$/.test(line) && !/^\s/.test(item.str) ? " " : ""}${item.str}`;
        y = itemY;
        if (item.hasEOL && line) close();
      }
      close();
      page.cleanup();
    }
    if (!blocks.some(block => !isPageFurniture(block.text))) throw new ExtractionError("no_text");
    return blocks;
  } catch (error) {
    if (error instanceof ExtractionError) throw error;
    throw new ExtractionError("unreadable_pdf");
  } finally {
    await task?.destroy();
  }
}

export async function extractExamQuestions(bytes: Uint8Array) {
  const questions = questionsFromLines((await readExamBlocks(bytes)).map(block => block.text));
  if (!questions.length) throw new ExtractionError("no_questions");
  return questions;
}

// The questions of a PDF with the part of the page each one covers (its screenshot), trimmed to the ink. A question
// whose lines have no position (a scanned page has no text at all) gets no regions and is shown as text.
export async function extractExamQuestionsWithRegions(bytes: Uint8Array) {
  const blocks = await readExamBlocks(bytes);
  const questions = questionsFromBlocks(blocks);
  if (!questions.length) throw new ExtractionError("no_questions");
  const regions = await trimQuestionRegions(bytes, questions.map(question => pdfQuestionRegions(blocks, question.blockIds, isPageFurniture)));
  return questions.map((question, index) => ({ text: question.text, sourceRegions: regions[index] }));
}
