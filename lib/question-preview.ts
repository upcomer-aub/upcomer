export type PdfQuestionRegion = { page: number; left: number; top: number; right: number; bottom: number };
export type QuestionPreview = { questionId: string; fileId: string; regions: PdfQuestionRegion[] };

export function readQuestionRegions(value: unknown): PdfQuestionRegion[] {
  if (!Array.isArray(value)) return [];
  return value.filter((region): region is PdfQuestionRegion => Boolean(region) && Number.isInteger(region.page) && region.page > 0
    && [region.left, region.top, region.right, region.bottom].every(Number.isFinite)
    && region.left < region.right && region.top < region.bottom);
}

export function questionPreviewFor(question: { id: string; fileId: string; sourceRegions?: unknown; textCorrectedAt?: Date | null }): QuestionPreview | undefined {
  const regions = readQuestionRegions(question.sourceRegions);
  if (!question.textCorrectedAt && regions.length) return { questionId: question.id, fileId: question.fileId, regions };
}

export function pdfQuestionRegions(blocks: Array<{ id: string; bounds?: PdfQuestionRegion }>, ids: string[], text: string) {
  // Plain text already displays well. Use the source layout for notation that PDF text runs tend to separate.
  if (!/[∂√∫∑πθ′″≠≤≥]|(?:^|\n)\s*[−-]?\s*\d+\s*(?=\n|$)|\b6\s*[=∈⊂]/u.test(text)) return [];
  const byId = new Map(blocks.map(block => [block.id, block.bounds]));
  const regions = new Map<number, PdfQuestionRegion>();
  for (const id of ids) {
    const bounds = byId.get(id);
    if (!bounds) continue;
    const previous = regions.get(bounds.page);
    regions.set(bounds.page, previous ? {
      page: bounds.page, left: Math.min(previous.left, bounds.left), top: Math.min(previous.top, bounds.top),
      right: Math.max(previous.right, bounds.right), bottom: Math.max(previous.bottom, bounds.bottom),
    } : bounds);
  }
  return [...regions.values()];
}
