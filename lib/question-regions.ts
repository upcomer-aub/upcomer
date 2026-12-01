import path from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PdfQuestionRegion } from "@/lib/question-preview";

// Rendering of question regions on the server (pdf.js with its Node canvas). Used once when a question's regions are
// saved, never per page view.

// Opens a PDF for drawing. A PDF that uses a standard font without embedding it (Helvetica, Times) needs pdf.js's own
// copies of those fonts (system fonts are never looked up: Node has no font loader), or its text is drawn blank.
export function openPdfForRendering(bytes: Uint8Array) {
  return getDocument({
    data: new Uint8Array(bytes), useSystemFonts: false,
    standardFontDataUrl: `${path.join(process.cwd(), "node_modules", "pdfjs-dist", "standard_fonts")}${path.sep}`,
  });
}

type Canvas = { canvas: unknown; context: CanvasRenderingContext2D };
type CanvasFactory = { create(width: number, height: number): Canvas; destroy(canvas: Canvas): void };

// Units per pixel when looking for ink: 2 pixels per PDF unit finds a thin rule or a light figure line.
const TRIM_SCALE = 2;
// A pixel darker than this on any channel is ink; paler shading and scanner noise are not.
const INK_BELOW = 225;

// Rows of a rendered region that hold ink: first and last, in pixels, or null for a blank region.
function inkRows(context: CanvasRenderingContext2D, width: number, height: number) {
  const { data } = context.getImageData(0, 0, width, height);
  let first = -1;
  let last = -1;
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const offset = (row * width + column) * 4;
      if (data[offset + 3] > 127 && Math.min(data[offset], data[offset + 1], data[offset + 2]) < INK_BELOW) {
        if (first < 0) first = row;
        last = row;
        break;
      }
    }
  }
  return first < 0 ? null : { first, last };
}

// Cuts the blank rows above and below each region, so a region that pdfQuestionRegions extended down to the next line,
// the footer, or the page end (to keep a figure) shows the figure but no empty space and no page furniture. The stored
// region is the trimmed one, so the screenshot's size is known before it loads (lazy loading, no layout jump).
// Regions are given per question; the PDF is opened once. A region with no ink at all (its text is invisible, or the
// page didn't draw) is dropped, so the question is shown as text instead of a blank image. A region that can't be
// rendered is kept as it was.
export async function trimQuestionRegions(bytes: Uint8Array, questions: PdfQuestionRegion[][]): Promise<PdfQuestionRegion[][]> {
  if (!questions.some(regions => regions.length)) return questions;
  let task: ReturnType<typeof getDocument> | undefined;
  try {
    task = openPdfForRendering(bytes);
    const pdf = await task.promise;
    const factory = pdf.canvasFactory as CanvasFactory;
    const trimmed: PdfQuestionRegion[][] = [];
    for (const regions of questions) {
      const out: PdfQuestionRegion[] = [];
      for (const region of regions) {
        if (region.page > pdf.numPages) { out.push(region); continue; }
        const page = await pdf.getPage(region.page);
        const base = page.getViewport({ scale: 1 });
        const top = Math.max(0, region.top);
        const bottom = Math.min(base.height, region.bottom);
        const left = Math.max(0, region.left);
        const right = Math.min(base.width, region.right);
        const width = Math.ceil((right - left) * TRIM_SCALE);
        const height = Math.ceil((bottom - top) * TRIM_SCALE);
        if (width <= 0 || height <= 0) { out.push(region); continue; }
        const canvas = factory.create(width, height);
        try {
          await page.render({
            canvasContext: canvas.context, viewport: page.getViewport({ scale: TRIM_SCALE }),
            transform: [1, 0, 0, 1, -left * TRIM_SCALE, -top * TRIM_SCALE], annotationMode: 0,
          }).promise;
          const ink = inkRows(canvas.context, width, height);
          if (ink) out.push({ ...region, top: top + ink.first / TRIM_SCALE, bottom: top + (ink.last + 1) / TRIM_SCALE });
        } finally {
          factory.destroy(canvas);
        }
      }
      trimmed.push(out);
    }
    return trimmed;
  } catch {
    return questions;
  } finally {
    await task?.destroy().catch(() => {});
  }
}
