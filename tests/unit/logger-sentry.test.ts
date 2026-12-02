import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Sentry step 3: every logError event also goes to Sentry. @sentry/nextjs is mocked; the scope records what the logger
// sets on it, so the grouping (fingerprint) and tag can be checked.
const sentry = vi.hoisted(() => {
  const scope = { setLevel: vi.fn(), setTag: vi.fn(), setFingerprint: vi.fn(), setContext: vi.fn() };
  return {
    scope,
    isEnabled: vi.fn(() => true),
    logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    withScope: vi.fn((callback: (s: typeof scope) => void) => callback(scope)),
    captureException: vi.fn(),
    captureMessage: vi.fn(),
  };
});
vi.mock("@sentry/nextjs", () => sentry);
import { configureLogger, logError, SENTRY_EVENT_TAG } from "@/lib/logger";

const saveLogEntry = vi.fn(async () => {});
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  configureLogger({ persist: true, store: async () => ({ saveLogEntry }) });
  sentry.isEnabled.mockReturnValue(true);
});
afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  configureLogger({ persist: false });
});

describe("logError -> Sentry", () => {
  it("sends a warn or info event as a Sentry log only, at its level, never as an issue", () => {
    logError("login_failed", { reason: "invalid_credentials", userId: "user-1" });
    logError("exam_processing_completed", { fileId: "file-1" });
    expect(sentry.logger.warn).toHaveBeenCalledWith("login_failed", { reason: "invalid_credentials", userId: "user-1", [SENTRY_EVENT_TAG]: "login_failed" });
    expect(sentry.logger.info).toHaveBeenCalledWith("exam_processing_completed", { fileId: "file-1", [SENTRY_EVENT_TAG]: "exam_processing_completed" });
    expect(sentry.captureMessage).not.toHaveBeenCalled();
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it("turns an error event into one issue per event name: fingerprint and tag are the event", () => {
    logError("upload_failed", { courseId: "course-1", errorType: "Error" });
    expect(sentry.logger.error).toHaveBeenCalledWith("upload_failed", { courseId: "course-1", errorType: "Error", [SENTRY_EVENT_TAG]: "upload_failed" });
    expect(sentry.scope.setFingerprint).toHaveBeenCalledWith(["upload_failed"]);
    expect(sentry.scope.setTag).toHaveBeenCalledWith(SENTRY_EVENT_TAG, "upload_failed");
    expect(sentry.scope.setContext).toHaveBeenCalledWith("log", { courseId: "course-1", errorType: "Error" });
    expect(sentry.captureMessage).toHaveBeenCalledWith("upload_failed", "error");
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it("captures the Error itself, for its stack trace, when the caller passes it", () => {
    const error = new Error("disk full");
    logError("upload_failed", { courseId: "course-1", errorType: "Error" }, error);
    expect(sentry.captureException).toHaveBeenCalledWith(error);
    expect(sentry.captureMessage).not.toHaveBeenCalled();
    expect(sentry.scope.setFingerprint).toHaveBeenCalledWith(["upload_failed"]);
  });

  it("raises a refusal caused by the database to an issue, like the console and the database log do", () => {
    logError("login_failed", { reason: "db_error", errorType: "PrismaClientKnownRequestError" }, new Error("timeout"));
    expect(sentry.logger.error).toHaveBeenCalled();
    expect(sentry.captureException).toHaveBeenCalled();
  });

  it("sends only the sanitised context: sensitive keys, control characters and long values never leave", () => {
    logError("upload_failed", { courseId: "course-1", password: "hunter2", userEmail: "a@b.c", reason: "a\u0000b", note: "x".repeat(300) });
    const [, attributes] = sentry.logger.error.mock.calls[0] as unknown as [string, Record<string, string>];
    expect(Object.keys(attributes).sort()).toEqual(["courseId", "note", SENTRY_EVENT_TAG, "reason"].sort());
    expect(attributes.reason).toBe("ab");
    expect(attributes.note.length).toBeLessThanOrEqual(201);
    expect(sentry.scope.setContext).toHaveBeenCalledWith("log", expect.not.objectContaining({ password: expect.anything() }));
  });

  it("calls nothing in Sentry when it is not set up", () => {
    sentry.isEnabled.mockReturnValue(false);
    logError("upload_failed", { courseId: "course-1" }, new Error("x"));
    expect(sentry.logger.error).not.toHaveBeenCalled();
    expect(sentry.withScope).not.toHaveBeenCalled();
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it("never breaks the caller, and the console line and database log still happen, if Sentry throws", async () => {
    sentry.logger.error.mockImplementationOnce(() => { throw new Error("sentry down"); });
    expect(() => logError("upload_failed", { courseId: "course-1" })).not.toThrow();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('"event":"upload_failed"'));
    await vi.waitFor(() => expect(saveLogEntry).toHaveBeenCalledWith(expect.objectContaining({ event: "upload_failed", courseId: "course-1" })));
  });

  it("keeps the error message out of the console line and the database log", async () => {
    logError("upload_failed", { courseId: "course-1" }, new Error("message with private text"));
    expect(console.error).not.toHaveBeenCalledWith(expect.stringContaining("private text"));
    await vi.waitFor(() => expect(saveLogEntry).toHaveBeenCalled());
    expect(JSON.stringify(saveLogEntry.mock.calls)).not.toContain("private text");
  });
});
