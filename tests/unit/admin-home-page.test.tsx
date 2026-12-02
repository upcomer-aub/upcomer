import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// Fix list I3: the admin home links to every admin area, and only an admin may open it.
const { requireAdmin } = vi.hoisted(() => ({ requireAdmin: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireAdmin }));
// Task 2 (C7): the admin home also counts what waits in each queue; keep that off the database here.
vi.mock("@/lib/admin-overview", () => ({ getAdminOverview: vi.fn().mockResolvedValue({ submissions: null, questionReports: null, adviceReports: null, processing: null }) }));
import AdminPage from "@/app/admin/page";

beforeEach(() => { requireAdmin.mockReset().mockResolvedValue({ id: "admin-1", role: "ADMIN" }); });

describe("the admin home", () => {
  it("asks for an admin first", async () => {
    await AdminPage();
    expect(requireAdmin).toHaveBeenCalledWith("/admin");
  });

  it("links to every admin area, including processing and answer keys", async () => {
    const html = renderToStaticMarkup(await AdminPage());
    for (const href of ["/admin/catalog", "/admin/files", "/admin/submissions", "/admin/uploads", "/admin/processing", "/admin/questions", "/admin/reports", "/admin/advice-reports", "/admin/monitoring"]) {
      expect(html).toContain(`href="${href}"`);
    }
    for (const title of ["Catalog", "Files", "Submissions", "Uploads", "Processing", "Question bank", "Answer keys", "Question reports", "Advice reports", "Monitoring"]) {
      expect(html).toContain(`<h2>${title}</h2>`);
    }
  });

  it("sends a student away and a visitor to log in, before rendering anything", async () => {
    requireAdmin.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    await expect(AdminPage()).rejects.toThrow("NEXT_NOT_FOUND");
    requireAdmin.mockRejectedValue(new Error("NEXT_REDIRECT /login?next=%2Fadmin"));
    await expect(AdminPage()).rejects.toThrow("NEXT_REDIRECT /login?next=%2Fadmin");
  });
});
