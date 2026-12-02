import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { FileUnavailableError, getOriginalFile } from "@/lib/files";
import { logError } from "@/lib/logger";
import { readQuestionRegions } from "@/lib/question-preview";
import { openPdfForRendering } from "@/lib/question-regions";

export const runtime = "nodejs";

type Canvas = { canvas: { toBuffer(type: "image/png"): Uint8Array }; context: CanvasRenderingContext2D };
type CanvasFactory = { create(width: number, height: number): Canvas; destroy(canvas: Canvas): void };

// Space around a region: 4 units at the sides (a two-column page has a narrow gutter), 5 above and below.
const SIDE_PADDING = 4;

const unavailable = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

// Every card on an exam page loads its screenshot. The browser keeps one for 5 minutes, then asks again with its ETag;
// an unchanged screenshot is answered 304 without reading or rendering the PDF. "private": a shared cache never keeps it.
const CACHE_CONTROL = "private, max-age=300, must-revalidate";
// Changes when anything that shapes the image does: the question, the stored file, the region, or how it is drawn.
const RENDER_VERSION = "2";
const etagOf = (questionId: string, storageKey: string, index: string, bounds: unknown) =>
  `"${createHash("sha256").update(JSON.stringify([RENDER_VERSION, questionId, storageKey, index, bounds])).digest("base64url").slice(0, 27)}"`;
const matches = (header: string | null, etag: string) => Boolean(header) && header!.split(",").some(value => value.trim().replace(/^W\//, "") === etag);

export async function GET(request: Request, { params }: { params: Promise<{ questionId: string; region: string }> }) {
  const { questionId, region } = await params;
  if (!/^\d{1,4}$/.test(region)) return unavailable();
  let task: ReturnType<typeof openPdfForRendering> | undefined;
  try {
    const question = await db.question.findFirst({
      where: { id: questionId, excludedFromBank: false, textCorrectedAt: null, file: { category: "EXAM", status: "PUBLISHED" } },
      select: { fileId: true, sourceRegions: true, file: { select: { storageKey: true } } },
    });
    const bounds = readQuestionRegions(question?.sourceRegions)[Number(region) - 1];
    if (!question || !bounds) return unavailable();
    // Only after every access check above (a published exam's question, not excluded, not corrected) is the browser's
    // copy confirmed; the PDF is then neither read nor rendered.
    const etag = etagOf(questionId, question.file.storageKey, region, bounds);
    if (matches(request.headers.get("if-none-match"), etag)) {
      return new Response(null, { status: 304, headers: { ETag: etag, "Cache-Control": CACHE_CONTROL } });
    }
    const { record, bytes } = await getOriginalFile(question.fileId);
    if (record.storageKey !== question.file.storageKey) return unavailable();
    task = openPdfForRendering(bytes);
    const pdf = await task.promise;
    if (bounds.page > pdf.numPages) return unavailable();
    const page = await pdf.getPage(bounds.page);
    const base = page.getViewport({ scale: 1 });
    const left = Math.max(0, bounds.left - SIDE_PADDING);
    const top = Math.max(0, bounds.top - 5);
    const width = Math.min(base.width, bounds.right + SIDE_PADDING) - left;
    const height = Math.min(base.height, bounds.bottom + 5) - top;
    if (width <= 0 || height <= 0) return unavailable();
    const scale = Math.min(2.3, 1800 / width, 2200 / height);
    const viewport = page.getViewport({ scale });
    const factory = pdf.canvasFactory as CanvasFactory;
    const canvas = factory.create(Math.ceil(width * scale), Math.ceil(height * scale));
    try {
      await page.render({ canvasContext: canvas.context, viewport, transform: [1, 0, 0, 1, -left * scale, -top * scale], annotationMode: 0 }).promise;
      return new Response(new Uint8Array(canvas.canvas.toBuffer("image/png")), {
        headers: { "Content-Type": "image/png", "Cache-Control": CACHE_CONTROL, ETag: etag, "X-Content-Type-Options": "nosniff" },
      });
    } finally {
      factory.destroy(canvas);
    }
  } catch (error) {
    if (!(error instanceof FileUnavailableError)) logError("file_open_failed", { questionId, errorType: error instanceof Error ? error.name : "Unknown" }, error);
    return unavailable();
  } finally {
    await task?.destroy().catch(() => {});
  }
}
