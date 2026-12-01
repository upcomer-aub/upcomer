import { beforeEach, describe, expect, it, vi } from "vitest";
import { layoutPdf } from "@/tests/integration/fixtures/layout-pdf";

const mocks = vi.hoisted(() => ({ findFirst: vi.fn(), getOriginalFile: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { question: { findFirst: mocks.findFirst } } }));
vi.mock("@/lib/files", () => ({ getOriginalFile: mocks.getOriginalFile, FileUnavailableError: class FileUnavailableError extends Error {} }));
vi.mock("@/lib/logger", () => ({ logError: vi.fn() }));
import { GET } from "@/app/question-previews/[questionId]/[region]/route";

const pdf = layoutPdf([[{ x: 72, y: 700, text: "1. Define a socket." }]]);
const region = { page: 1, left: 72, top: 84, right: 180, bottom: 96 };
const question = { fileId: "file-a", sourceRegions: [region], file: { storageKey: "exams/a.pdf" } };
const get = (headers: Record<string, string> = {}, index = "1") =>
  GET(new Request("http://localhost/question-previews/q1/1", { headers }), { params: Promise.resolve({ questionId: "q1", region: index }) });

beforeEach(() => {
  mocks.findFirst.mockReset().mockResolvedValue(question);
  mocks.getOriginalFile.mockReset().mockResolvedValue({ record: { storageKey: "exams/a.pdf" }, bytes: pdf });
});

describe("question screenshot route caching", () => {
  it("serves the PNG with an ETag and a short private cache", async () => {
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toBe("private, max-age=300, must-revalidate");
    expect(response.headers.get("etag")).toMatch(/^"[\w-]{27}"$/);
    expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(100);
  });
  it("answers 304 to the same ETag without reading or rendering the PDF", async () => {
    const etag = (await get()).headers.get("etag")!;
    mocks.getOriginalFile.mockClear();
    for (const header of [etag, `W/${etag}`, `"other", ${etag}`]) {
      const response = await get({ "if-none-match": header });
      expect(response.status).toBe(304);
      expect(response.headers.get("etag")).toBe(etag);
    }
    expect(mocks.getOriginalFile).not.toHaveBeenCalled();
  });
  it("checks access before the ETag: a question no longer shown gets 404 even with a matching ETag", async () => {
    const etag = (await get()).headers.get("etag")!;
    // Corrected, excluded, or no longer published: the access query finds nothing.
    mocks.findFirst.mockResolvedValue(null);
    expect((await get({ "if-none-match": etag })).status).toBe(404);
    expect(mocks.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: "q1", excludedFromBank: false, textCorrectedAt: null, file: { category: "EXAM", status: "PUBLISHED" } },
    }));
  });
  it("gives a new ETag when the file or the region changes", async () => {
    const first = (await get()).headers.get("etag");
    mocks.findFirst.mockResolvedValue({ ...question, file: { storageKey: "exams/b.pdf" } });
    mocks.getOriginalFile.mockResolvedValue({ record: { storageKey: "exams/b.pdf" }, bytes: pdf });
    const replaced = (await get()).headers.get("etag");
    mocks.findFirst.mockResolvedValue({ ...question, file: { storageKey: "exams/b.pdf" }, sourceRegions: [{ ...region, bottom: 120 }] });
    const moved = (await get()).headers.get("etag");
    expect(new Set([first, replaced, moved]).size).toBe(3);
  });
  it("draws text in a standard font that isn't embedded (it rendered blank before)", async () => {
    const png = Buffer.from(await (await get()).arrayBuffer());
    // A blank render compresses to almost nothing; drawn text does not.
    expect(png.byteLength).toBeGreaterThan(1500);
  });
});
