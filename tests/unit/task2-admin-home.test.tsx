import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// Task 2, change C7 (QA 6.4): the admin home says how much waits in each queue, in words, and every admin queue page leads
// back to it. Counts are read only after the admin check, and a count that cannot be read never breaks the page.
const mocks = vi.hoisted(() => ({
  requireAdmin: vi.fn(), countPending: vi.fn(), questionReports: vi.fn(), adviceReports: vi.fn(), files: vi.fn(), logError: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ requireAdmin: mocks.requireAdmin }));
vi.mock("@/lib/submissions", () => ({ countPendingSubmissions: mocks.countPending }));
vi.mock("@/lib/exam-processing", () => ({ canRetryRun: (run: { status: string }) => run.status === "FAILED" }));
vi.mock("@/lib/logger", () => ({ logError: mocks.logError }));
vi.mock("@/lib/db", () => ({ db: { questionReport: { findMany: mocks.questionReports }, adviceReport: { findMany: mocks.adviceReports }, courseFile: { findMany: mocks.files } } }));
import AdminPage from "@/app/admin/page";
import UploadsPage from "@/app/admin/uploads/page";
import { getAdminOverview } from "@/lib/admin-overview";

const run = (status: string) => ({ processingRuns: [{ status, createdAt: new Date() }] });
const card = (html: string, title: string) => html.split("<section").find(part => part.includes(`<h2>${title}</h2>`)) ?? "";

beforeEach(() => {
  Object.values(mocks).forEach(mock => mock.mockReset());
  mocks.requireAdmin.mockResolvedValue({ id: "admin-1", role: "ADMIN" });
  mocks.countPending.mockResolvedValue(3);
  // Two reports on one question and one on a question without a group: two items, as on the reports page.
  mocks.questionReports.mockResolvedValue([{ id: "r1", groupId: "g1" }, { id: "r2", groupId: "g1" }, { id: "r3", groupId: null }]);
  mocks.adviceReports.mockResolvedValue([{ adviceId: "a1" }]);
  mocks.files.mockResolvedValue([run("FAILED"), run("SUCCEEDED"), run("FAILED")]);
});

describe("getAdminOverview", () => {
  it("counts each queue's own items", async () => {
    expect(await getAdminOverview()).toEqual({ submissions: 3, questionReports: 2, adviceReports: 1, processing: 2 });
    expect(mocks.adviceReports).toHaveBeenCalledWith(expect.objectContaining({ where: { status: "OPEN" }, distinct: ["adviceId"] }));
  });
  it("leaves out a count it cannot read, logging only the error type", async () => {
    mocks.questionReports.mockRejectedValue(new TypeError("database down"));
    mocks.countPending.mockRejectedValue(new Error("database down"));
    expect(await getAdminOverview()).toEqual({ submissions: null, questionReports: null, adviceReports: 1, processing: 2 });
    expect(mocks.logError).toHaveBeenCalledWith("question_report_retrieval_failed", { operation: "admin_overview", errorType: "TypeError" });
  });
});

describe("the admin home", () => {
  it("says in words how much waits in each queue", async () => {
    const html = renderToStaticMarkup(await AdminPage());
    expect(card(html, "Submissions")).toContain("3 waiting");
    expect(card(html, "Question reports")).toContain("2 waiting");
    expect(card(html, "Advice reports")).toContain("1 waiting");
    expect(card(html, "Processing")).toContain("2 waiting");
    expect(card(html, "Catalog")).not.toContain("waiting");
  });
  it("says when a queue is empty, and shows nothing for a count it could not read", async () => {
    mocks.countPending.mockResolvedValue(0);
    mocks.files.mockRejectedValue(new Error("database down"));
    const html = renderToStaticMarkup(await AdminPage());
    expect(card(html, "Submissions")).toContain("Nothing waiting");
    expect(card(html, "Processing")).not.toContain("waiting");
  });
  it("reads no count before the admin check passes", async () => {
    mocks.requireAdmin.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    await expect(AdminPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.countPending).not.toHaveBeenCalled();
    expect(mocks.questionReports).not.toHaveBeenCalled();
  });
});

describe("the uploads page", () => {
  it("leads back to the admin home", async () => {
    expect(renderToStaticMarkup(await UploadsPage())).toContain('href="/admin">← Admin</a>');
  });
});
