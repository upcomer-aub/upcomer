import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// Task 2, change C4: when processing failed because of the file itself, Retry reads the same bytes and fails again, so the
// processing page also offers the fix that works: replacing the file (US-73). Failures a retry can fix offer Retry only.
const mocks = vi.hoisted(() => ({ requireAdmin: vi.fn(), getRuns: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireAdmin: mocks.requireAdmin }));
vi.mock("@/lib/exam-processing", async () => {
  const { processingReason } = await import("@/lib/exam-processing-reasons");
  return {
    getExamProcessingRuns: mocks.getRuns, retryFailedExam: vi.fn(), processingReason,
    canRetryRun: (run: { status: string; createdAt?: Date }) => run.status === "FAILED" || (run.status === "RUNNING" && run.createdAt !== undefined),
  };
});
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
import ProcessingPage from "@/app/admin/processing/page";
import { isFileProblem } from "@/lib/exam-processing-reasons";

const file = (id: string, run: Record<string, unknown>) => ({ id, title: `Paper ${id}`, course: { code: "EECE350" }, processingRuns: [{ id: `run-${id}`, stage: "EXTRACTION", reason: null, ...run }] });
const render = async () => renderToStaticMarkup(await ProcessingPage({ searchParams: Promise.resolve({}) }));
const card = (html: string, id: string) => html.split("<li").find(part => part.includes(`Paper ${id}<`)) ?? "";

beforeEach(() => {
  mocks.requireAdmin.mockReset().mockResolvedValue({ id: "admin-1", role: "ADMIN" });
  mocks.getRuns.mockReset();
});

describe("the processing page after a failure", () => {
  it("offers Replace file, beside Retry, when the file itself has no usable questions", async () => {
    mocks.getRuns.mockResolvedValue(["no_questions", "no_text", "unreadable_pdf", "unsupported_type", "missing_file"].map(reason => file(reason, { status: "FAILED", reason })));
    const html = await render();
    for (const reason of ["no_questions", "no_text", "unreadable_pdf", "unsupported_type", "missing_file"]) {
      const item = card(html, reason);
      expect(item).toContain(`href="/admin/files/${reason}/manage"`);
      expect(item).toContain(`aria-label="Replace the file of Paper ${reason}"`);
      expect(item).toContain("Retrying reads the same file again.");
      expect(item).toContain(">Retry<");
    }
  });
  it("offers Retry only when a retry can help: grouping, the AI service, or an unexpected failure", async () => {
    mocks.getRuns.mockResolvedValue(["grouping_failed", "ai_exam_unavailable", "unexpected"].map(reason => file(reason, { status: "FAILED", reason, stage: "GROUPING" })));
    const html = await render();
    expect(html).toContain(">Retry<");
    expect(html).not.toContain("Replace file");
  });
  it("offers nothing to fix for a completed run, and Retry only for an interrupted one", async () => {
    mocks.getRuns.mockResolvedValue([file("done", { status: "SUCCEEDED" }), file("stuck", { status: "RUNNING", createdAt: new Date(0) })]);
    const html = await render();
    expect(card(html, "done")).not.toContain("Retry");
    expect(card(html, "stuck")).toContain(">Retry<");
    expect(html).not.toContain("Replace file");
  });
});

describe("isFileProblem", () => {
  it("knows only the file reasons, and nothing from the object prototype", () => {
    expect(isFileProblem("no_questions")).toBe(true);
    expect(isFileProblem("grouping_failed")).toBe(false);
    expect(isFileProblem(null)).toBe(false);
    expect(isFileProblem("constructor")).toBe(false);
  });
});
