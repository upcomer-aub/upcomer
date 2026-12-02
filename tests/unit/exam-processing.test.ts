import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  file: { findUnique: vi.fn(), findMany: vi.fn() },
  run: { create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), findFirst: vi.fn() },
  countQuestions: vi.fn(), deleteQuestions: vi.fn(), createQuestions: vi.fn(), transaction: vi.fn(), lock: vi.fn(),
  getOriginalFile: vi.fn(), extract: vi.fn(), readBlocks: vi.fn(), rebuild: vi.fn(), regroup: vi.fn(), assign: vi.fn(), log: vi.fn(), fillRegions: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ db: {
  courseFile: mocks.file, fileProcessingRun: mocks.run,
  question: { count: mocks.countQuestions }, $transaction: mocks.transaction,
} }));
vi.mock("@/lib/files", () => ({ getOriginalFile: mocks.getOriginalFile, FileUnavailableError: class FileUnavailableError extends Error {} }));
vi.mock("@/lib/exam-extraction", () => ({
  extractExamQuestions: mocks.extract,
  // The extracted questions with their screenshot regions: a string has none; an object gives its own.
  extractExamQuestionsWithRegions: async (bytes: Uint8Array) => ((await mocks.extract(bytes)) as Array<string | { text: string; sourceRegions: unknown[] }>)
    .map(item => (typeof item === "string" ? { text: item, sourceRegions: [] } : item)),
  isPageFurniture: () => false,
  readExamBlocks: mocks.readBlocks,
  ExtractionError: class ExtractionError extends Error { constructor(public reason: string) { super(reason); } },
}));
vi.mock("@/lib/question-bank", () => ({
  rebuildQuestionBank: mocks.rebuild, regroupCourseInTransaction: mocks.regroup,
  courseExams: (courseId: string) => ({ courseId, category: "EXAM", status: "PUBLISHED" }),
}));
vi.mock("@/lib/logger", () => ({ logError: mocks.log }));
vi.mock("@/lib/question-preview-backfill", () => ({ fillCourseSourceRegions: mocks.fillRegions }));
// Trimming renders PDFs; these tests use made-up bytes, so regions are kept as computed.
vi.mock("@/lib/question-regions", () => ({ trimQuestionRegions: async (_bytes: Uint8Array, regions: unknown[][]) => regions }));
import { ExtractionError } from "@/lib/exam-extraction";
import { aiExamPipelineEnabled } from "@/lib/ai-exam-bank";
import { FileUnavailableError } from "@/lib/files";
import { canRetryRun, getExamProcessingRuns, processExamFile, retryFailedExam } from "@/lib/exam-processing";

beforeEach(() => {
  for (const mock of [mocks.file.findUnique, mocks.file.findMany, mocks.run.create, mocks.run.update, mocks.run.updateMany, mocks.run.findFirst,
    mocks.countQuestions, mocks.deleteQuestions, mocks.createQuestions, mocks.transaction, mocks.lock, mocks.getOriginalFile, mocks.extract,
    mocks.readBlocks, mocks.rebuild, mocks.regroup, mocks.assign, mocks.log, mocks.fillRegions]) mock.mockReset();
  mocks.file.findUnique.mockResolvedValue({ id: "file-a", courseId: "course-a", category: "EXAM", status: "PUBLISHED", mimeType: "application/pdf", storageKey: "exams/file-a.pdf", updatedAt: new Date("2026-01-01") });
  mocks.run.create.mockImplementation(async () => {
    mocks.run.findFirst.mockResolvedValue({ id: "run-a", status: "RUNNING" });
    return { id: "run-a" };
  });
  mocks.run.update.mockResolvedValue({});
  mocks.run.updateMany.mockResolvedValue({ count: 1 });
  mocks.getOriginalFile.mockResolvedValue({ bytes: new Uint8Array([1]) });
  mocks.extract.mockResolvedValue(["1. First question?", "2. Second question?"]);
  mocks.countQuestions.mockResolvedValue(0);
  mocks.rebuild.mockResolvedValue({ ok: true });
  mocks.transaction.mockImplementation((work: (tx: object) => unknown) => work({ $executeRaw: mocks.lock, courseFile: mocks.file, fileProcessingRun: mocks.run, question: { deleteMany: mocks.deleteQuestions, createMany: mocks.createQuestions, updateMany: mocks.assign } }));
});

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("exam processing and retry", () => {
  it("defaults to AI with a provider and keeps local processing available", () => {
    const env: NodeJS.ProcessEnv = { NODE_ENV: "test", DEEPSEEK_API_KEY: "fixture-key" };
    expect(aiExamPipelineEnabled(env)).toBe(true);
    expect(aiExamPipelineEnabled({ ...env, AI_EXAM_PIPELINE_ENABLED: "false" })).toBe(false);
    expect(aiExamPipelineEnabled({ NODE_ENV: "test", AI_EXAM_PIPELINE_ENABLED: "true" })).toBe(false);
  });

  it("saves screenshot regions for a new AI question whose lines have bounds", async () => {
    vi.stubEnv("AI_EXAM_PIPELINE_ENABLED", undefined);
    vi.stubEnv("DEEPSEEK_API_KEY", "fixture-key");
    mocks.readBlocks.mockResolvedValue([
      { id: "b1", page: 1, x: 72, y: 50, text: "1. Explain binary search.", bounds: { page: 1, left: 72, top: 40, right: 400, bottom: 52 }, pageHeight: 792 },
      { id: "b2", page: 1, x: 72, y: 300, text: "2. Define a tree.", bounds: { page: 1, left: 72, top: 300, right: 300, bottom: 312 }, pageHeight: 792 },
    ]);
    mocks.file.findMany.mockResolvedValue([{ ...await mocks.file.findUnique(), year: 2025, questions: [] }]);
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      rankedQuestions: [{ rank: 1, paperCount: 1, representativeOccurrence: 0, occurrences: [{ paperId: "file-a", blockIds: ["b1"] }] }],
    }) } }] }))));
    expect(await processExamFile("file-a")).toMatchObject({ ok: true });
    // Down to just above the next line (the trimming that follows is mocked out here).
    expect(mocks.createQuestions).toHaveBeenCalledWith({ data: [expect.objectContaining({
      fileId: "file-a", text: "1. Explain binary search.", sourceRegions: [{ page: 1, left: 72, top: 40, right: 400, bottom: 294 }],
    })] });
  });

  it.each([false, true])("validates and commits the AI multi-paper ranking atomically (stale snapshot: %s)", async stale => {
    vi.stubEnv("AI_EXAM_PIPELINE_ENABLED", undefined);
    vi.stubEnv("DEEPSEEK_API_KEY", "fixture-key");
    mocks.readBlocks.mockResolvedValue([{ id: "b1", page: 1, x: 20, y: 50, text: "1. Explain binary search." }]);
    const files = [
      { ...await mocks.file.findUnique(), year: 2025, questions: [] },
      { id: "previous", year: 2024, questions: [{ id: "old-question", number: 1, text: "Describe binary search.", excludedFromBank: false }] },
    ];
    mocks.file.findMany.mockResolvedValueOnce(files).mockResolvedValue(stale ? files.slice(0, 1) : files);
    const fetcher = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      rankedQuestions: [{ rank: 1, paperCount: 2, representativeOccurrence: 0,
        occurrences: [{ paperId: "file-a", blockIds: ["b1"] }, { paperId: "previous", blockIds: ["q1"] }] }],
    }) } }] })));
    vi.stubGlobal("fetch", fetcher);
    const result = await processExamFile("file-a");
    expect(fetcher).toHaveBeenCalledTimes(1);
    if (stale) {
      expect(result).toMatchObject({ ok: false, reason: "superseded" });
      expect(mocks.createQuestions).not.toHaveBeenCalled();
      expect(mocks.assign).not.toHaveBeenCalled();
      expect(mocks.regroup).not.toHaveBeenCalled();
      return;
    }
    expect(result).toEqual({ ok: true, runId: "run-a", questionCount: 1 });
    expect(mocks.createQuestions).toHaveBeenCalledWith({ data: [{ fileId: "file-a", number: 1, text: "1. Explain binary search.", aiGroupKey: "course-a:r:explain binary search" }] });
    expect(mocks.assign).toHaveBeenCalledWith(expect.objectContaining({ data: { aiGroupKey: "course-a:m:explain binary search" } }));
    expect(mocks.regroup).toHaveBeenCalledWith(expect.anything(), "course-a");
    expect(mocks.run.update).toHaveBeenLastCalledWith({ where: { id: "run-a" }, data: { status: "SUCCEEDED", stage: "GROUPING" } });
  });

  it("never writes old extracted text after the source file revision changes", async () => {
    const snapshot = await mocks.file.findUnique();
    mocks.extract.mockImplementation(async () => {
      mocks.file.findUnique.mockResolvedValue({ ...snapshot, storageKey: "exams/new.pdf", updatedAt: new Date("2026-01-02") });
      return ["Obsolete question text"];
    });
    expect(await processExamFile("file-a")).toMatchObject({ ok: false, reason: "superseded" });
    expect(mocks.deleteQuestions).not.toHaveBeenCalled();
    expect(mocks.createQuestions).not.toHaveBeenCalled();
    expect(mocks.run.updateMany).toHaveBeenCalledWith({ where: { id: "run-a", status: "RUNNING" }, data: { status: "FAILED", stage: "EXTRACTION", reason: "superseded" } });
  });
  it("an expired attempt cannot publish questions after a newer retry takes over", async () => {
    mocks.extract.mockImplementation(async () => {
      mocks.run.findFirst.mockResolvedValue({ id: "newer-run", status: "RUNNING" });
      return ["Obsolete question text"];
    });
    expect(await processExamFile("file-a")).toMatchObject({ ok: false, reason: "superseded" });
    expect(mocks.createQuestions).not.toHaveBeenCalled();
    expect(mocks.rebuild).not.toHaveBeenCalled();
  });
  it("refuses a stale displayed run even if the newer run has also failed", async () => {
    mocks.run.findFirst.mockResolvedValue({ id: "new-run", status: "FAILED" });
    expect(await retryFailedExam("file-a", "old-run")).toEqual({ ok: false, reason: "not_failed" });
    expect(mocks.run.create).not.toHaveBeenCalled();
  });
  it("refuses a queued retry when another attempt has already run and failed again", async () => {
    mocks.run.findFirst.mockResolvedValueOnce({ id: "old-run", status: "FAILED" })
      .mockResolvedValueOnce({ id: "new-failed-run", status: "FAILED" });
    expect(await retryFailedExam("file-a")).toEqual({ ok: false, reason: "not_failed" });
    expect(mocks.run.create).not.toHaveBeenCalled();
  });
  it("stores extracted questions, groups them, and records success", async () => {
    expect(await processExamFile("file-a")).toEqual({ ok: true, runId: "run-a", questionCount: 2 });
    expect(mocks.createQuestions).toHaveBeenCalledWith({ data: [
      { fileId: "file-a", number: 1, text: "1. First question?" },
      { fileId: "file-a", number: 2, text: "2. Second question?" },
    ] });
    expect(mocks.rebuild).toHaveBeenCalledWith("course-a");
    expect(mocks.run.update).toHaveBeenLastCalledWith({ where: { id: "run-a" }, data: { status: "SUCCEEDED" } });
    // The course's older questions without a screenshot get one after a successful run.
    expect(mocks.fillRegions).toHaveBeenCalledWith("course-a");
  });
  it("stores each question's screenshot regions with it, and none for a question without bounds", async () => {
    const region = { page: 1, left: 72, top: 40, right: 400, bottom: 90 };
    mocks.extract.mockResolvedValue([{ text: "1. First question?", sourceRegions: [region] }, { text: "2. Second question?", sourceRegions: [] }]);
    await processExamFile("file-a");
    expect(mocks.createQuestions).toHaveBeenCalledWith({ data: [
      { fileId: "file-a", number: 1, text: "1. First question?", sourceRegions: [region] },
      { fileId: "file-a", number: 2, text: "2. Second question?" },
    ] });
  });

  it("records the extraction stage and reason for an image-only PDF", async () => {
    mocks.extract.mockRejectedValue(new ExtractionError("no_text"));
    expect(await processExamFile("file-a")).toMatchObject({ ok: false, reason: "no_text" });
    expect(mocks.run.update).toHaveBeenCalledWith({ where: { id: "run-a" }, data: { status: "FAILED", stage: "EXTRACTION", reason: "no_text" } });
    expect(mocks.createQuestions).not.toHaveBeenCalled();
    expect(mocks.fillRegions).not.toHaveBeenCalled();
  });

  it("logs a successful retry with IDs, count and elapsed time, without the extracted text", async () => {
    mocks.run.findFirst.mockResolvedValue({ status: "FAILED" });
    await retryFailedExam("file-a");
    expect(mocks.log).toHaveBeenCalledWith("exam_processing_started", { fileId: "file-a", courseId: "course-a", runId: "run-a", retry: "true" });
    expect(mocks.log).toHaveBeenCalledWith("exam_processing_completed", expect.objectContaining({ retry: "true", questionCount: "2", durationMs: expect.any(String) }));
    expect(JSON.stringify(mocks.log.mock.calls)).not.toContain("First question");
  });

  it("returns a controlled retry failure when the latest run cannot be read", async () => {
    mocks.run.findFirst.mockRejectedValue(new Error("private database connection details"));
    expect(await retryFailedExam("file-a")).toEqual({ ok: false, reason: "unexpected" });
    expect(mocks.log).toHaveBeenCalledWith("exam_processing_failed", { fileId: "file-a", retry: "true", reason: "unexpected", errorType: "Error" }, expect.any(Error));
    expect(mocks.run.create).not.toHaveBeenCalled();
    expect(JSON.stringify(mocks.log.mock.calls)).not.toContain("private");
  });

  it("logs a failed status save instead of silently hiding it", async () => {
    mocks.extract.mockRejectedValue(new ExtractionError("no_text"));
    mocks.run.update.mockRejectedValue(new Error("private database details"));
    expect(await processExamFile("file-a")).toMatchObject({ ok: false, reason: "no_text" });
    expect(mocks.log).toHaveBeenCalledWith("exam_processing_record_failed", expect.objectContaining({ runId: "run-a", stage: "EXTRACTION", reason: "no_text", errorType: "Error" }));
    expect(mocks.log).toHaveBeenCalledWith("exam_processing_failed", expect.objectContaining({ reason: "no_text" }), expect.any(Error));
    expect(JSON.stringify(mocks.log.mock.calls)).not.toContain("private");
  });

  it("logs a processing-list read failure and lets the error page handle it", async () => {
    mocks.file.findMany.mockRejectedValue(new Error("private database details"));
    await expect(getExamProcessingRuns()).rejects.toThrow();
    expect(mocks.log).toHaveBeenCalledWith("exam_processing_retrieval_failed", { errorType: "Error" }, expect.any(Error));
  });

  it("retains extracted question IDs when retrying only the failed grouping stage", async () => {
    mocks.countQuestions.mockResolvedValue(2);
    mocks.run.findFirst.mockResolvedValue({ status: "FAILED", stage: "GROUPING" });
    expect(await retryFailedExam("file-a")).toMatchObject({ ok: true, questionCount: 2 });
    expect(mocks.extract).not.toHaveBeenCalled();
    expect(mocks.deleteQuestions).not.toHaveBeenCalled();
    expect(mocks.createQuestions).not.toHaveBeenCalled();
  });

  it("records a grouping failure and allows retry", async () => {
    mocks.rebuild.mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true });
    expect(await processExamFile("file-a")).toMatchObject({ ok: false, reason: "grouping_failed" });
    mocks.run.findFirst.mockResolvedValue({ status: "FAILED" });
    expect(await retryFailedExam("file-a")).toMatchObject({ ok: true });
    expect(mocks.extract).toHaveBeenCalledTimes(2);
  });

  it("retries successfully after a missing stored file becomes available", async () => {
    mocks.getOriginalFile.mockRejectedValueOnce(new FileUnavailableError("missing_file")).mockResolvedValueOnce({ bytes: new Uint8Array([1]) });
    expect(await processExamFile("file-a")).toMatchObject({ ok: false, reason: "missing_file" });
    mocks.run.findFirst.mockResolvedValue({ status: "FAILED" });
    expect(await retryFailedExam("file-a")).toMatchObject({ ok: true, questionCount: 2 });
  });

  it("ranks existing questions without replacing them", async () => {
    mocks.countQuestions.mockResolvedValue(2);
    expect(await processExamFile("file-a")).toMatchObject({ ok: true, questionCount: 2 });
    expect(mocks.extract).not.toHaveBeenCalled();
    expect(mocks.createQuestions).not.toHaveBeenCalled();
    expect(mocks.rebuild).toHaveBeenCalledWith("course-a");
  });

  it("does not process pending exams or retry a successful run", async () => {
    mocks.file.findUnique.mockResolvedValue({ id: "file-a", category: "EXAM", status: "PENDING" });
    expect(await processExamFile("file-a")).toEqual({ ok: false, reason: "not_eligible" });
    expect(mocks.run.create).not.toHaveBeenCalled();
    mocks.run.findFirst.mockResolvedValue({ status: "SUCCEEDED" });
    expect(await retryFailedExam("file-a")).toEqual({ ok: false, reason: "not_failed" });
  });

  it("does not throw after an upload when a processing run cannot be created", async () => {
    mocks.run.create.mockRejectedValue(new Error("database unavailable"));
    expect(await processExamFile("file-a")).toEqual({ ok: false, reason: "unexpected" });
    expect(mocks.log).toHaveBeenCalledWith("exam_processing_failed", expect.objectContaining({ fileId: "file-a", stage: "EXTRACTION", reason: "unexpected" }), expect.any(Error));
  });

  it("allows retry of an interrupted run, while a recent running attempt stays protected", async () => {
    const now = new Date("2026-10-18T12:00:00Z");
    expect(canRetryRun({ status: "RUNNING", createdAt: new Date("2026-10-18T11:59:00Z") }, now)).toBe(false);
    expect(canRetryRun({ status: "RUNNING", createdAt: new Date("2026-10-18T11:30:00Z") }, now)).toBe(true);
    mocks.run.findFirst.mockResolvedValue({ status: "RUNNING", createdAt: new Date(Date.now() - 30 * 60_000) });
    expect(await retryFailedExam("file-a")).toMatchObject({ ok: true });
  });

  it("starts a run under a per-file lock, and refuses a retry another retry has just started", async () => {
    await processExamFile("file-a");
    expect(mocks.lock.mock.calls[0].slice(1)).toEqual(["course-a"]);
    expect(mocks.lock.mock.calls[1].slice(1)).toEqual(["exam-processing:file-a"]);
    mocks.run.create.mockClear();
    mocks.extract.mockClear();
    // Failed when the retry was clicked, but another retry started a run before this one got the lock.
    mocks.run.findFirst.mockResolvedValueOnce({ status: "FAILED" }).mockResolvedValueOnce({ status: "RUNNING", createdAt: new Date() });
    expect(await retryFailedExam("file-a")).toEqual({ ok: false, reason: "not_failed" });
    expect(mocks.run.create).not.toHaveBeenCalled();
    expect(mocks.extract).not.toHaveBeenCalled();
  });
});
