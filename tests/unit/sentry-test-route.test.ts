import { beforeEach, describe, expect, it, vi } from "vitest";

const { getAdminUser, isEnabled, info } = vi.hoisted(() => ({ getAdminUser: vi.fn(), isEnabled: vi.fn(), info: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getAdminUser }));
vi.mock("@sentry/nextjs", () => ({ isEnabled, logger: { info } }));
import { GET } from "@/app/api/admin/sentry-test/route";

beforeEach(() => { getAdminUser.mockReset(); isEnabled.mockReset(); info.mockReset(); });

describe("GET /api/admin/sentry-test", () => {
  it("checks for an admin first and refuses everyone else", async () => {
    getAdminUser.mockResolvedValue(null);
    isEnabled.mockReturnValue(true);
    const response = await GET();
    expect(getAdminUser).toHaveBeenCalledWith("GET /api/admin/sentry-test");
    expect(response.status).toBe(403);
    expect(info).not.toHaveBeenCalled();
  });
  it("does not exist when Sentry is off", async () => {
    getAdminUser.mockResolvedValue({ id: "admin-1", role: "ADMIN" });
    isEnabled.mockReturnValue(false);
    expect((await GET()).status).toBe(404);
    expect(info).not.toHaveBeenCalled();
  });
  it("sends a test log line with the admin's id only, then throws a test error", async () => {
    getAdminUser.mockResolvedValue({ id: "admin-1", role: "ADMIN", email: "admin@mail.aub.edu" });
    isEnabled.mockReturnValue(true);
    await expect(GET()).rejects.toThrow("Sentry test error");
    expect(info).toHaveBeenCalledWith("sentry_test", { userId: "admin-1" });
  });
});
