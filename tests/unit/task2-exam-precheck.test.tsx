import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// Task 2, change C3 (QA 5.1): an exam must never go live with 0 questions without the admin being told. The review queue
// reads each pending exam on the page before Publish (nothing saved), and Publish and the admin upload say what processing
// really did.
const mocks = vi.hoisted(() => ({
  getOriginalFile: vi.fn(), extractExamQuestions: vi.fn(), aiExamPipelineEnabled: vi.fn(),
  findFirst: vi.fn(), count: vi.fn(), requireAdmin: vi.fn(), reviewSubmission: vi.fn(), getReviewQueue: vi.fn(),
  redirect: vi.fn((url: string) => { throw new Error(`NEXT_REDIRECT ${url}`); }),
}));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/lib/db", () => ({ db: { fileProcessingRun: { findFirst: mocks.findFirst }, question: { count: mocks.count } } }));
vi.mock("@/lib/files", async original => ({ ...await original<typeof import("@/lib/files")>(), getOriginalFile: mocks.getOriginalFile }));
vi.mock("@/lib/exam-extraction", async original => ({ ...await original<typeof import("@/lib/exam-extraction")>(), extractExamQuestions: mocks.extractExamQuestions }));
vi.mock("@/lib/ai-exam-bank", () => ({ aiExamPipelineEnabled: mocks.aiExamPipelineEnabled }));
vi.mock("@/lib/auth", () => ({ requireAdmin: mocks.requireAdmin }));
vi.mock("@/lib/submission-review", () => ({ reviewSubmission: mocks.reviewSubmission, getReviewQueue: mocks.getReviewQueue }));
import SubmissionQueuePage from "@/app/admin/submissions/page";
import { checkPendingExams, getProcessingOutcome } from "@/lib/exam-precheck";
import { ExtractionError } from "@/lib/exam-extraction";
import { FileUnavailableError } from "@/lib/files";
import { publishSubmissionAction } from "@/lib/submission-review-actions";

const pdf = (id: string) => ({ record: { id, mimeType: "application/pdf" }, bytes: new Uint8Array([1]) });
const exam = (id: string) => ({ id, category: "EXAM" as const });
let errors: ReturnType<typeof vi.spyOn>;
const logged = () => errors.mock.calls.map(call => JSON.parse(String(call[0])));

beforeEach(() => {
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
  for (const mock of Object.values(mocks)) if (mock !== mocks.redirect) mock.mockReset();
  mocks.redirect.mockClear();
  mocks.aiExamPipelineEnabled.mockReturnValue(false);
  mocks.getOriginalFile.mockImplementation(async (id: string) => pdf(id));
  mocks.requireAdmin.mockResolvedValue({ id: "admin-1", role: "ADMIN" });
  mocks.reviewSubmission.mockResolvedValue({ ok: true });
});

describe("the question check before publishing", () => {
  it("counts the numbered questions of each exam, reading the file as an admin and saving nothing", async () => {
    mocks.extractExamQuestions.mockResolvedValue(["Define a socket.", "Compare TCP and UDP.", "What is ARP?"]);
    const checks = await checkPendingExams([exam("file-a")]);
    expect(checks.get("file-a")).toEqual({ status: "found", count: 3 });
    expect(mocks.getOriginalFile).toHaveBeenCalledWith("file-a", { id: "", role: "ADMIN" });
    expect(mocks.findFirst).not.toHaveBeenCalled();
  });
  it("reads only the exams, never the materials", async () => {
    mocks.extractExamQuestions.mockResolvedValue(["Q"]);
    const checks = await checkPendingExams([exam("file-a"), { id: "notes", category: "MATERIAL" }]);
    expect([...checks.keys()]).toEqual(["file-a"]);
    expect(mocks.getOriginalFile).toHaveBeenCalledTimes(1);
    expect(await checkPendingExams([{ id: "notes", category: "MATERIAL" }])).toEqual(new Map());
  });
  it("says why a file can give no questions, with the pipeline's own message", async () => {
    mocks.extractExamQuestions.mockRejectedValueOnce(new ExtractionError("no_questions")).mockRejectedValueOnce(new ExtractionError("no_text"));
    mocks.getOriginalFile.mockImplementation(async (id: string) => {
      if (id === "gone") throw new FileUnavailableError("missing_file");
      if (id === "word") return { record: { id, mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }, bytes: new Uint8Array() };
      return pdf(id);
    });
    const checks = await checkPendingExams([exam("numbers"), exam("scan"), exam("gone"), exam("word")]);
    expect(checks.get("numbers")).toEqual({ status: "none", reason: "no_questions", message: "No numbered questions were found in this PDF." });
    expect(checks.get("scan")).toMatchObject({ status: "none", reason: "no_text" });
    expect(checks.get("gone")).toMatchObject({ status: "none", reason: "missing_file" });
    expect(checks.get("word")).toMatchObject({ status: "none", reason: "unsupported_type" });
  });
  it("with the AI pipeline on, text without numbered questions is unclear rather than none", async () => {
    mocks.aiExamPipelineEnabled.mockReturnValue(true);
    mocks.extractExamQuestions.mockRejectedValue(new ExtractionError("no_questions"));
    expect((await checkPendingExams([exam("file-a")])).get("file-a")).toMatchObject({ status: "unclear", reason: "no_questions" });
  });
  it("treats its own failure as unknown and logs only IDs and the error type", async () => {
    mocks.extractExamQuestions.mockRejectedValue(new TypeError("Secret Title inside"));
    expect((await checkPendingExams([exam("file-a")])).get("file-a")).toEqual({ status: "unknown" });
    expect(logged()).toContainEqual(expect.objectContaining({ event: "exam_processing_retrieval_failed", fileId: "file-a", operation: "question_check", errorType: "TypeError" }));
    expect(JSON.stringify(logged())).not.toContain("Secret");
  });
});

describe("the processing outcome after publishing", () => {
  it("is the question count of a run that succeeded", async () => {
    mocks.findFirst.mockResolvedValue({ status: "SUCCEEDED", reason: null });
    mocks.count.mockResolvedValue(12);
    expect(await getProcessingOutcome("file-a")).toEqual({ ok: true, questionCount: 12 });
    expect(mocks.count).toHaveBeenCalledWith({ where: { fileId: "file-a" } });
  });
  it("is the reason of a run that failed, and nothing for a material or a run still going", async () => {
    mocks.findFirst.mockResolvedValueOnce({ status: "FAILED", reason: "no_questions" }).mockResolvedValueOnce(null).mockResolvedValueOnce({ status: "RUNNING", reason: null });
    expect(await getProcessingOutcome("file-a")).toEqual({ ok: false, reason: "no_questions" });
    expect(await getProcessingOutcome("notes")).toBeNull();
    expect(await getProcessingOutcome("busy")).toBeNull();
  });
  it("is nothing, never an error, when it can't be read: the file is already published", async () => {
    mocks.findFirst.mockRejectedValue(new TypeError("down"));
    expect(await getProcessingOutcome("file-a")).toBeNull();
    expect(logged()).toContainEqual(expect.objectContaining({ event: "exam_processing_retrieval_failed", fileId: "file-a", operation: "processing_outcome" }));
  });
});

describe("Publish", () => {
  const form = (fields: Record<string, string>) => { const data = new FormData(); for (const [k, v] of Object.entries(fields)) data.set(k, v); return data; };
  const redirectedTo = async (run: Promise<unknown>) => { await expect(run).rejects.toThrow("NEXT_REDIRECT"); return mocks.redirect.mock.calls.at(-1)?.[0]; };
  it("keeps the usual address when processing succeeded, or for a material", async () => {
    mocks.findFirst.mockResolvedValueOnce({ status: "SUCCEEDED", reason: null }).mockResolvedValueOnce(null);
    mocks.count.mockResolvedValue(4);
    expect(await redirectedTo(publishSubmissionAction(form({ id: "file-a", page: "2" })))).toBe("/admin/submissions?published=1&page=2");
    expect(await redirectedTo(publishSubmissionAction(form({ id: "notes" })))).toBe("/admin/submissions?published=1");
  });
  it("reports that no questions were extracted, with the reason code only", async () => {
    mocks.findFirst.mockResolvedValue({ status: "FAILED", reason: "no_questions" });
    expect(await redirectedTo(publishSubmissionAction(form({ id: "file-a" })))).toBe("/admin/submissions?published=1&processing=failed&reason=no_questions");
  });
  it("never reads processing when the review was refused", async () => {
    mocks.reviewSubmission.mockResolvedValue({ ok: false, error: "not_pending" });
    expect(await redirectedTo(publishSubmissionAction(form({ id: "file-a" })))).toBe("/admin/submissions?error=not_pending");
    expect(mocks.findFirst).not.toHaveBeenCalled();
  });
});

describe("the review queue page", () => {
  const course = { id: "course-a", code: "EECE350", name: "Computer Networks" };
  const item = (id: string, title: string, category: "EXAM" | "MATERIAL") => ({ id, title, category, courseId: course.id, course, createdAt: new Date("2026-10-01T08:00:00Z"),
    submittedBy: { id: "s", name: "Student" }, professor: null, term: null, year: null, topic: null, examType: null });
  const render = async (params: Record<string, string> = {}) => renderToStaticMarkup(await SubmissionQueuePage({ searchParams: Promise.resolve(params) }));
  beforeEach(() => {
    mocks.getReviewQueue.mockResolvedValue({ items: [item("good", "Typed Final", "EXAM"), item("scan", "Scanned Midterm", "EXAM"), item("notes", "Lecture Notes", "MATERIAL")], total: 3, page: 1, totalPages: 1 });
    mocks.extractExamQuestions.mockImplementation(async () => ["Q1", "Q2"]);
    mocks.getOriginalFile.mockImplementation(async (id: string) => { if (id === "scan") throw new FileUnavailableError("missing_file"); return pdf(id); });
  });
  it("shows each exam's question check in words, and names Publish honestly when it found none", async () => {
    const html = await render();
    expect(html).toContain("2 numbered questions found");
    expect(html).toContain("The stored file is missing or unavailable.");
    expect(html).toContain('aria-label="Publish Typed Final"');
    expect(html).toContain('aria-label="Publish Scanned Midterm without questions"');
    expect(html).toContain(">Publish without questions<");
    expect(html).toContain('aria-label="Publish Lecture Notes"');
    expect(html.match(/Question check:/g)).toHaveLength(2);
  });
  it("keeps the usual notice after a publish that processed fine", async () => {
    const html = await render({ published: "1" });
    expect(html).toContain("Published. The file is on its course page now, and an exam&#x27;s questions join the question bank.");
    expect(html).not.toContain('role="alert"');
  });
  it("says when publishing extracted no questions, as an alert with the reason and the way to processing", async () => {
    const html = await render({ published: "1", processing: "failed", reason: "no_questions" });
    expect(html).toContain('role="alert"');
    expect(html).toContain("no questions were extracted from it: No numbered questions were found in this PDF.");
    expect(html).toContain('href="/admin/processing"');
    expect(html).not.toContain("join the question bank");
  });
  it("never shows a reason typed into the address", async () => {
    const html = await render({ published: "1", processing: "failed", reason: "<script>alert(1)</script>" });
    expect(html).toContain("Processing failed unexpectedly.");
    expect(html).not.toContain("<script>alert");
  });
});
