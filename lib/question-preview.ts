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
export type LayoutBlock = { id: string; page?: number; text: string; bounds?: PdfQuestionRegion; pageHeight?: number };

// A bare printed page number ("3") in the top or bottom margin. isPageFurniture can't tell it from text by itself,
// so the extraction may attach it to the question above; its position shows it is page furniture.
function isMarginNumber(block: LayoutBlock) {
  if (!block.bounds || !block.pageHeight || !/^\d{1,4}$/.test(block.text.trim())) return false;
  return block.bounds.top > block.pageHeight * 0.9 || block.bounds.bottom < block.pageHeight * 0.08;
}

// Space left between a question and the block below it. The image route pads each region by 5 units, so the next line
// never shows.
export const NEXT_BLOCK_GAP = 6;

// The part of each page a question covers, one region per page, for its screenshot (every question with bounds, not
// only math). Each region:
// - is as wide as the question's own lines, so on a two-column page it never takes in the other column;
// - runs down to just above the next line on that page (the next question or a heading), or to the
//   footer or the page end when nothing follows, so a figure under the text is kept (on an earlier page of a question
//   that runs on, the same: down to the footer or the page end);
// - on a continuation page, starts just below whatever is above it (a header), so a figure at the top is kept.
// The extended space is then trimmed to the ink by trimQuestionRegions, so no blank space or page number shows.
// `isFurniture` names page numbers and footers (isPageFurniture): such a line is never taken as part of the question,
// even when it was listed in `ids`; like any line below the question, it ends the region above it.
export function pdfQuestionRegions(blocks: LayoutBlock[], ids: string[], isFurniture: (text: string) => boolean = () => false) {
  const own = new Set(ids);
  const placed = blocks.filter((block): block is LayoutBlock & { bounds: PdfQuestionRegion } => Boolean(block.bounds));
  const mine = placed.filter(block => own.has(block.id) && !isFurniture(block.text) && !isMarginNumber(block));
  const pages = [...new Set(mine.map(block => block.bounds.page))];
  return pages.map((page, index): PdfQuestionRegion => {
    const onPage = mine.filter(block => block.bounds.page === page).map(block => block.bounds);
    const text = {
      left: Math.min(...onPage.map(bounds => bounds.left)), top: Math.min(...onPage.map(bounds => bounds.top)),
      right: Math.max(...onPage.map(bounds => bounds.right)), bottom: Math.max(...onPage.map(bounds => bounds.bottom)),
    };
    // Lines of other questions, headings, and footers in the same column (overlapping the question's width).
    const others = placed.filter(block => block.bounds.page === page && !mine.includes(block)
      && block.bounds.left < text.right && block.bounds.right > text.left);
    const pageHeight = mine.find(block => block.bounds.page === page)?.pageHeight;
    // Below: the nearest line under the text; it ends the region whether it is content or a footer.
    const below = others.filter(block => block.bounds.top >= text.bottom - 1).sort((a, b) => a.bounds.top - b.bounds.top)[0];
    const bottom = below ? below.bounds.top - NEXT_BLOCK_GAP : pageHeight ?? text.bottom;
    // Above, on a continuation page only: the nearest line over the text (a running header), else the page top.
    const above = others.filter(block => block.bounds.bottom <= text.top + 1).sort((a, b) => b.bounds.bottom - a.bounds.bottom)[0];
    const top = index === 0 ? text.top : above ? above.bounds.bottom + NEXT_BLOCK_GAP : 0;
    return {
      page, left: text.left, right: text.right,
      top: Math.min(text.top, top),
      bottom: Math.max(text.bottom, bottom),
    };
  });
}
