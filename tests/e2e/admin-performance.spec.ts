import { expect as baseExpect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { logInAsAdmin } from "./fixtures";

const expect = baseExpect.configure({ timeout: 15_000 });
// The server itself writes these rows and deletes them by its own retention; this file writes none.
const db = new PrismaClient();
test.afterAll(async () => { await db.$disconnect(); });

test("the public endpoints say only what they should", async ({ request }) => {
  const health = await request.get("/api/health");
  expect(health.status()).toBe(200);
  expect(await health.json()).toEqual({ status: "ok" });
  const version = await request.get("/api/version");
  expect(Object.keys(await version.json())).toEqual(["commit"]);
  // Its own address for the rate limit: every browser of this run calls from 127.0.0.1. Without a proxy the header is trusted as sent.
  const headers = { "x-real-ip": `e2e-${Date.now()}` };
  expect((await request.post("/api/vitals", { headers, data: { metric: "LCP", value: 900, path: "/login" } })).status()).toBe(204);
  expect((await request.post("/api/vitals", { headers, data: { metric: "LCP", value: 900, path: `/${"x".repeat(900)}` } })).status()).toBe(413);
});

// Proves the timing under `next start`: a real request must reach the table, by template and without its query.
test("real requests are measured and shown to an admin", async ({ page, request }) => {
  test.setTimeout(180_000);
  const start = new Date(Math.floor(Date.now() / 60_000) * 60_000);
  expect((await request.get("/login?next=%2Fprivate-words")).status()).toBe(200);
  // Saved once the minute is over.
  await expect.poll(() => db.metricMinute.count({ where: { route: "GET /login", minute: { gte: start } } }), { timeout: 120_000, intervals: [3000] }).toBeGreaterThanOrEqual(1);
  expect(await db.metricMinute.count({ where: { route: { contains: "private-words" } } })).toBe(0);
  expect(await db.healthCheck.count({ where: { ok: true } })).toBeGreaterThanOrEqual(1);

  await logInAsAdmin(page);
  await page.goto("/admin");
  await page.getByRole("link", { name: "Open performance" }).click();
  await expect(page).toHaveURL(/\/admin\/performance$/);
  await expect(page.getByRole("heading", { name: "Performance", exact: true })).toBeVisible();
  await expect(page.getByTestId("performance-tiles")).toContainText("Requests per minute");
  await expect(page.getByTestId("slow-routes").getByRole("row").nth(1)).toBeVisible();
  await page.getByRole("link", { name: "Last 24 hours" }).click();
  await expect(page).toHaveURL(/range=24h/);
});

test("a visitor is sent to log in", async ({ page }) => {
  await page.goto("/admin/performance");
  await expect(page).toHaveURL("/login?next=%2Fadmin%2Fperformance");
});
