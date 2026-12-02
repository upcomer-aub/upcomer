import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { detectExamType, type DetectedExamType } from "@/lib/exam-type-detection";

// Server side of exam type detection: the text of a PDF's first pages, read with pdfjs as the extraction does. A file
// that isn't a readable PDF has no text (""), so only its name can say which exam it is.

export async function firstPagesText(bytes: Uint8Array, pages = 2): Promise<string> {
  let task: ReturnType<typeof getDocument> | undefined;
  try {
    task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: true });
    const document = await task.promise;
    const lines: string[] = [];
    for (let number = 1; number <= Math.min(pages, document.numPages); number++) {
      const page = await document.getPage(number);
      const { items } = await page.getTextContent();
      let line = "";
      for (const item of items) {
        if (!("str" in item)) continue;
        line += item.str;
        if (item.hasEOL) { lines.push(line); line = ""; } else if (!line.endsWith(" ")) line += " ";
      }
      if (line.trim()) lines.push(line);
    }
    return lines.join("\n").replaceAll("\u0000", "");
  } catch {
    return "";
  } finally {
    await task?.destroy().catch(() => undefined);
  }
}

// The detected type of an uploaded file: its name first, then its first two pages. Never throws.
export async function detectUploadExamType(fileName: string, bytes: Uint8Array): Promise<DetectedExamType | null> {
  const fromName = detectExamType(fileName);
  if (fromName) return fromName;
  return detectExamType("", await firstPagesText(bytes));
}
