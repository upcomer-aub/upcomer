import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAdmin: vi.fn(), findUnique: vi.fn(), fill: vi.fn(), logError: vi.fn(),
  redirect: vi.fn((url: string) => { throw new Error(`NEXT_REDIRECT ${url}`); }),
}));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/lib/auth", () => ({ requireAdmin: mocks.requireAdmin }));
vi.mock("@/lib/db", () => ({ db: { course: { findUnique: mocks.findUnique } } }));
vi.mock("@/lib/logger", () => ({ logError: mocks.logError }));
vi.mock("@/lib/question-preview-backfill", () => ({ fillMissingSourceRegions: mocks.fill }));
import { refreshQuestionScreenshotsAction } from "@/lib/question-preview-actions";

const form = (courseId: string) => { const data = new FormData(); data.set("courseId", courseId); return data; };
const counts = { files: 2, filled: 3, alreadyHad: 0, unchanged: 5, corrected: 1, excluded: 0, noBounds: 0, noMatch: 7, fileMissing: 2, unreadable: 0 };

beforeEach(() => {
  Object.values(mocks).forEach(mock => mock.mockClear());
  mocks.requireAdmin.mockReset().mockResolvedValue({ id: "admin-1", role: "ADMIN" });
  mocks.findUnique.mockReset().mockResolvedValue({ id: "course-eece350" });
  mocks.fill.mockReset().mockResolvedValue(counts);
});

describe("refreshQuestionScreenshotsAction", () => {
  it("checks the admin first, refreshes that course only, and reports the counts", async () => {
    await expect(refreshQuestionScreenshotsAction(form("course-eece350")))
      .rejects.toThrow("NEXT_REDIRECT /admin/questions?screenshots=course-eece350&filled=3&unchanged=5&noMatch=7&fileMissing=2");
    expect(mocks.fill).toHaveBeenCalledWith({ apply: true, refresh: true, courseId: "course-eece350", userId: "admin-1" });
    expect(mocks.requireAdmin).toHaveBeenCalledWith("/admin/questions");
    expect(mocks.requireAdmin.mock.invocationCallOrder[0]).toBeLessThan(mocks.findUnique.mock.invocationCallOrder[0]);
  });
  it("never refreshes for a non-admin", async () => {
    mocks.requireAdmin.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    await expect(refreshQuestionScreenshotsAction(form("course-eece350"))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.fill).not.toHaveBeenCalled();
  });
  it("refuses a course that doesn't exist, or a missing course ID", async () => {
    mocks.findUnique.mockResolvedValue(null);
    await expect(refreshQuestionScreenshotsAction(form("course-x"))).rejects.toThrow("NEXT_REDIRECT /admin/questions?error=not_found");
    await expect(refreshQuestionScreenshotsAction(new FormData())).rejects.toThrow("NEXT_REDIRECT /admin/questions?error=not_found");
    expect(mocks.fill).not.toHaveBeenCalled();
  });
  it("logs a failure with IDs and the error type only, and says so", async () => {
    mocks.fill.mockRejectedValue(new TypeError("details that are never logged"));
    await expect(refreshQuestionScreenshotsAction(form("course-eece350"))).rejects.toThrow("NEXT_REDIRECT /admin/questions?error=screenshots_failed");
    expect(mocks.logError).toHaveBeenCalledWith("question_previews_fill_failed", { courseId: "course-eece350", userId: "admin-1", errorType: "TypeError" }, expect.any(Error));
  });
});
