import { beforeEach, describe, expect, it, vi } from "vitest";

// Fix list L4 (US-46): checkAlternativeVersion asks alternativeVersionFits (US-45's own pool and selection rule) whether
// another version of a mock exam could be made, with the exam's own settings and every question of its family to avoid,
// exactly as createAlternativeMockExam passes them. It never writes. Anything it can't tell (no such exam of the student's,
// a failed read) is null, so the page keeps the button and the action still decides. The database is mocked here; the real
// pool and the agreement with createAlternativeMockExam are in tests/integration/mock-exam-versions.test.ts.

const db = vi.hoisted(() => ({ mockExam: { findFirst: vi.fn() }, mockExamQuestion: { findMany: vi.fn() } }));
const fits = vi.hoisted(() => vi.fn());
const logError = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ db }));
vi.mock("@/lib/mock-exams", () => ({ alternativeVersionFits: fits, createMockExam: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logError, errorCode: (error: unknown) => (error as { code?: string } | null)?.code }));
import { checkAlternativeVersion } from "@/lib/mock-exam-versions";

const exam = { id: "mock-2", courseId: "course-a", originalId: "mock-1", topicKeys: ["tcp"], length: 3, difficulty: "HARD", includeGenerated: true, timeLimitMinutes: 30 };
const used = [{ groupId: "g1", generatedQuestionId: null, text: "Explain the handshake." }, { groupId: null, generatedQuestionId: "gen-1", text: "A generated task." }];

beforeEach(() => {
  db.mockExam.findFirst.mockReset().mockResolvedValue(exam);
  db.mockExamQuestion.findMany.mockReset().mockResolvedValue(used);
  fits.mockReset().mockResolvedValue({ ok: true });
  logError.mockReset();
});

describe("checkAlternativeVersion (fix list L4)", () => {
  it("reads only the student's own exam, and its whole family's questions", async () => {
    await checkAlternativeVersion("student-1", "mock-2");
    expect(db.mockExam.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "mock-2", userId: "student-1" } }));
    expect(db.mockExamQuestion.findMany).toHaveBeenCalledWith({
      where: { mockExam: { userId: "student-1", OR: [{ id: "mock-1" }, { originalId: "mock-1" }] } },
      select: { groupId: true, generatedQuestionId: true, text: true },
    });
  });
  it("passes the exam's own settings and the family's questions to avoid, as making a version does", async () => {
    await checkAlternativeVersion("student-1", "mock-2");
    const [userId, input, avoid] = fits.mock.calls[0];
    expect(userId).toBe("student-1");
    expect(input).toEqual({ courseId: "course-a", length: "3", difficulty: "HARD", topics: ["tcp"], includeGenerated: true, timeLimit: "30", examType: "" });
    expect([...avoid.ids].sort()).toEqual(["g1", "gen-1"]);
    expect(avoid.texts.size).toBe(2);
  });
  it("says a version can be made, or why not, with the exam's length", async () => {
    expect(await checkAlternativeVersion("student-1", "mock-2")).toEqual({ ok: true });
    fits.mockResolvedValue({ ok: false, error: "not_enough_questions", available: 1 });
    expect(await checkAlternativeVersion("student-1", "mock-2")).toEqual({ ok: false, error: "not_enough_questions", available: 1, length: 3 });
    fits.mockResolvedValue({ ok: false, error: "topic_invalid", available: 0 });
    expect(await checkAlternativeVersion("student-1", "mock-2")).toEqual({ ok: false, error: "topic_invalid", available: 0, length: 3 });
  });
  it("can't tell (null) for an exam that is not the student's, without reading further", async () => {
    db.mockExam.findFirst.mockResolvedValue(null);
    expect(await checkAlternativeVersion("student-1", "someone-elses")).toBeNull();
    expect(db.mockExamQuestion.findMany).not.toHaveBeenCalled();
    expect(fits).not.toHaveBeenCalled();
    expect(await checkAlternativeVersion("student-1", "")).toBeNull();
  });
  it("can't tell (null) when the settings can't be checked", async () => {
    fits.mockResolvedValue(null);
    expect(await checkAlternativeVersion("student-1", "mock-2")).toBeNull();
  });
  it("can't tell (null) when a read fails, and logs IDs and the error type only", async () => {
    db.mockExamQuestion.findMany.mockRejectedValue(Object.assign(new Error("connection lost Explain the handshake."), { name: "PrismaClientKnownRequestError", code: "P1001" }));
    expect(await checkAlternativeVersion("student-1", "mock-2")).toBeNull();
    expect(logError).toHaveBeenCalledWith("mock_exam_version_failed", { userId: "student-1", mockExamId: "mock-2", entity: "check", errorType: "PrismaClientKnownRequestError", errorCode: "P1001" }, expect.any(Error));
    expect(JSON.stringify(logError.mock.calls)).not.toContain("handshake");
  });
});
