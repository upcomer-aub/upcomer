export type PdfQuestionRegion = { page: number; left: number; top: number; right: number; bottom: number };
export type QuestionPreview = { questionId: string; fileId: string; regions: PdfQuestionRegion[] };

export function readQuestionRegions(value: unknown): PdfQuestionRegion[] {
  if (!Array.isArray(value)) return [];
  return value.filter((region): region is PdfQuestionRegion => Boolean(region) && Number.isInteger(region.page) && region.page > 0
    && [region.left, region.top, region.right, region.bottom].every(Number.isFinite)
    && region.left < region.right && region.top < region.bottom);
}

// An admin-corrected question keeps showing its text: a screenshot would show the uncorrected original.
export function questionPreviewFor(question: { id: string; fileId: string; sourceRegions?: unknown; textCorrectedAt?: Date | null }): QuestionPreview | undefined {
  const regions = readQuestionRegions(question.sourceRegions);
  if (!question.textCorrectedAt && regions.length) return { questionId: question.id, fileId: question.fileId, regions };
}

// One line of a PDF page as readExamBlocks reads it, with its box in page units (top-left origin).
export type LayoutBlock = { id: string; page?: number; text: string; bounds?: PdfQuestionRegion; pageHeight?: number; pageWidth?: number };

// A bare printed page number ("3") in the top or bottom margin. isPageFurniture can't tell it from text by itself,
// so the extraction may attach it to the question above; its position shows it is page furniture.
function isMarginNumber(block: LayoutBlock) {
  if (!block.bounds || !block.pageHeight || !/^\d{1,4}$/.test(block.text.trim())) return false;
  return block.bounds.top > block.pageHeight * 0.9 || block.bounds.bottom < block.pageHeight * 0.08;
}

// The left and right edges of the column a question is in. Without the page width, just the question's lines.
// A page is two-column when two lines sit side by side, one wholly in each half; then the column is the question's half
// (or the whole page for a question that spans both). Otherwise it is the whole page width. trimQuestionRegions then
// cuts the sides to the ink, so a figure wider than the question's lines is kept but the margins are not.
function textColumn(content: Array<{ bounds: PdfQuestionRegion }>, text: { left: number; right: number }, pageWidth?: number) {
  if (!pageWidth) return { left: text.left, right: text.right };
  const middle = pageWidth / 2;
  const leftHalf = content.filter(block => block.bounds.right <= middle);
  const rightHalf = content.filter(block => block.bounds.left >= middle);
  const twoColumns = leftHalf.some(a => rightHalf.some(b => a.bounds.top < b.bounds.bottom && b.bounds.top < a.bounds.bottom));
  if (!twoColumns) return { left: Math.min(text.left, 0), right: Math.max(text.right, pageWidth) };
  // The columns meet in the middle of the gutter: between the left column's longest line (which may run past the
  // page's middle) and where the right column's lines start.
  const rightStart = Math.min(...rightHalf.map(block => block.bounds.left));
  const leftEnd = Math.max(...content.filter(block => block.bounds.left < middle && block.bounds.right <= rightStart).map(block => block.bounds.right));
  const gutter = (leftEnd + rightStart) / 2;
  const column = text.right <= gutter ? { left: 0, right: gutter }
    : text.left >= gutter ? { left: gutter, right: pageWidth }
    : { left: 0, right: pageWidth };
  return { left: Math.min(text.left, column.left), right: Math.max(text.right, column.right) };
}

// A line that starts a new part of the paper, never the rest of a question: the next exercise or problem, a solution or
// answer section, an appendix or a formula sheet. Only a whole heading counts: "Answer the following questions:" or
// "Problem solving is..." are question text.
const SECTION_START = /^(?:(?:exercise|problem)\s+\d+\b|solutions?\s*(?::|$)|answers?(?:\s+key)?\s*:?$|appendix\b|formula\s+sheet\b)/i;
const ENDS_SENTENCE = /[.?!:]\s*$/;
// The top of a page where a running header may sit above a question that continues onto it.
const HEADER_ZONE = 0.1;

type PlacedBlock = LayoutBlock & { bounds: PdfQuestionRegion };

// The question's own lines that are really its content. The extraction can attach the pages after a question to it (its
// solution, the next "Exercise", an appendix), so:
// - the lines stop at the first one (after the first) that starts a new part of the paper;
// - the question continues onto a page only when it is the very next page and the question's line is the first thing
//   on it (a running header or a page number above it is fine);
// - after two pages, only while the text clearly runs on: the page before ended mid-sentence, or the new page starts
//   lower case.
function questionContent(mine: PlacedBlock[], placed: PlacedBlock[], isFurniture: (text: string) => boolean) {
  const stop = mine.findIndex((block, index) => index > 0 && SECTION_START.test(block.text.trim()));
  const lines = stop < 0 ? mine : mine.slice(0, stop);
  if (!lines.length) return lines;
  const pages = [lines[0].bounds.page];
  for (const page of [...new Set(lines.map(block => block.bounds.page))].slice(1)) {
    const previous = pages[pages.length - 1];
    if (page !== previous + 1) break;
    const onPage = lines.filter(block => block.bounds.page === page);
    const first = onPage[0];
    const left = Math.min(...onPage.map(block => block.bounds.left));
    const right = Math.max(...onPage.map(block => block.bounds.right));
    const above = placed.some(block => block.bounds.page === page && !lines.includes(block)
      && block.bounds.bottom <= first.bounds.top + 1 && block.bounds.left < right && block.bounds.right > left
      && !isFurniture(block.text) && !isMarginNumber(block)
      && !(block.pageHeight && block.bounds.bottom <= block.pageHeight * HEADER_ZONE));
    if (above) break;
    if (pages.length >= 2) {
      const last = lines.filter(block => block.bounds.page === previous).at(-1)!;
      if (ENDS_SENTENCE.test(last.text) && !/^\p{Ll}/u.test(first.text.trim())) break;
    }
    pages.push(page);
  }
  return lines.filter(block => pages.includes(block.bounds.page));
}

// Space left between a question and the block below it. The image route pads each region by 5 units, so the next line
// never shows.
export const NEXT_BLOCK_GAP = 6;

// The part of each page a question covers, one region per page, for its screenshot (every question with bounds, not
// only math). Each region:
// - is as wide as the question's column (the page, or on a two-column page the question's half), so a figure wider than
//   the question's lines is kept and the other column never shows;
// - runs down to just above the next line on that page (the next question or a heading), or to the
//   footer or the page end when nothing follows, so a figure under the text is kept (on an earlier page of a question
//   that runs on, the same: down to the footer or the page end);
// - on a continuation page, starts just below whatever is above it (a header), so a figure at the top is kept;
// - stops where the question's content ends (questionContent): never its solution, the next exercise, or an appendix.
// The extended space is then trimmed to the ink by trimQuestionRegions, so no blank space, margin or page number shows.
// `isFurniture` names page numbers and footers (isPageFurniture): such a line is never taken as part of the question,
// even when it was listed in `ids`; like any line below the question, it ends the region above it.
export function pdfQuestionRegions(blocks: LayoutBlock[], ids: string[], isFurniture: (text: string) => boolean = () => false) {
  const own = new Set(ids);
  const placed = blocks.filter((block): block is PlacedBlock => Boolean(block.bounds));
  const mine = questionContent(placed.filter(block => own.has(block.id) && !isFurniture(block.text) && !isMarginNumber(block)), placed, isFurniture);
  const pages = [...new Set(mine.map(block => block.bounds.page))];
  return pages.map((page, index): PdfQuestionRegion => {
    const onPage = mine.filter(block => block.bounds.page === page).map(block => block.bounds);
    const text = {
      left: Math.min(...onPage.map(bounds => bounds.left)), top: Math.min(...onPage.map(bounds => bounds.top)),
      right: Math.max(...onPage.map(bounds => bounds.right)), bottom: Math.max(...onPage.map(bounds => bounds.bottom)),
    };
    const pageHeight = mine.find(block => block.bounds.page === page)?.pageHeight;
    const column = textColumn(placed.filter(block => block.bounds.page === page && !isFurniture(block.text) && !isMarginNumber(block)), text,
      mine.find(block => block.bounds.page === page)?.pageWidth);
    // Lines of other questions, headings, and footers in the same column.
    const others = placed.filter(block => block.bounds.page === page && !mine.includes(block)
      && block.bounds.left < column.right && block.bounds.right > column.left);
    // Below: the nearest line under the text; it ends the region whether it is content or a footer.
    const below = others.filter(block => block.bounds.top >= text.bottom - 1).sort((a, b) => a.bounds.top - b.bounds.top)[0];
    const bottom = below ? below.bounds.top - NEXT_BLOCK_GAP : pageHeight ?? text.bottom;
    // Above, on a continuation page only: the nearest line over the text (a running header), else the page top.
    const above = others.filter(block => block.bounds.bottom <= text.top + 1).sort((a, b) => b.bounds.bottom - a.bounds.bottom)[0];
    const top = index === 0 ? text.top : above ? above.bounds.bottom + NEXT_BLOCK_GAP : 0;
    return {
      page, left: column.left, right: column.right,
      top: Math.min(text.top, top),
      bottom: Math.max(text.bottom, bottom),
    };
  });
}
