import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { linesPdf } from "../integration/fixtures/layout-pdf";
import { logInAsAdmin } from "./fixtures";

// The admin "Refresh question screenshots" button on /admin/questions: it runs the screenshot backfill (refresh) for one
// course on the server, where its PDFs are stored. Everything is in a throwaway course with its own stored PDF and
// questions saved without screenshots, deleted at the end.
const stamp = String(Date.now()).slice(-8);
const courseId = `qa-shots-course-${stamp}`;
const code = `QS${stamp}`;
const fileId = `qa-shots-file-${stamp}`;
const storageKey = `exams/qa-shots-${stamp}.pdf`;
const student = { id: `qa-shots-student-${stamp}`, email: `qa-shots-${stamp}@mail.aub.edu`, password: "screenshots-pass-1" };
const texts = ["Define latency.", "Define jitter.", "Define throughput."];
const root = path.resolve(process.env.FILE_STORAGE_ROOT || "public/uploads");
const db = new PrismaClient();

test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  await mkdir(path.join(root, "exams"), { recursive: true });
  await writeFile(path.join(root, storageKey), Buffer.from(linesPdf([["Final", ...texts.map((text, index) => `${index + 1}. ${text}`)]])));
  await db.course.create({ data: { id: courseId, code, name: `Screenshots Course ${stamp}`, facultyId: "faculty-eng" } });
  await db.courseFile.create({ data: {
    id: fileId, courseId, title: `Screenshots Final ${stamp}`, year: 2025, category: "EXAM", status: "PUBLISHED",
    originalFileName: "final.pdf", storageKey, mimeType: "application/pdf",
    questions: { create: texts.map((text, index) => ({ number: index + 1, text })) },
  } });
  await db.user.create({ data: { id: student.id, email: student.email, name: "Screenshots Student", passwordHash: await bcrypt.hash(student.password, 10) } });
});
test.afterAll(async () => {
  try {
    await unlink(path.join(root, storageKey)).catch(() => undefined);
    await db.course.deleteMany({ where: { id: courseId } });
    await db.session.deleteMany({ where: { userId: student.id } });
    await db.user.deleteMany({ where: { id: student.id } });
  } finally {
    await db.$disconnect();
  }
});

const button = `Refresh question screenshots for ${code}`;

test("an admin refreshes a course's question screenshots and sees the counts; a second refresh changes nothing", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto("/admin/questions");
  await page.getByRole("button", { name: button, exact: true }).click();
  await expect(page.getByRole("status")).toContainText(`Refreshed question screenshots for ${code}: 3 filled, 0 unchanged, 0 not found in their PDF, 0 with their PDF missing.`);
  const saved = await db.question.findMany({ where: { fileId }, select: { sourceRegions: true } });
  expect(saved.every(question => Array.isArray(question.sourceRegions) && question.sourceRegions.length === 1)).toBe(true);

  await page.getByRole("button", { name: button, exact: true }).click();
  await expect(page.getByRole("status")).toContainText(`Refreshed question screenshots for ${code}: 0 filled, 3 unchanged`);
});

test("students and visitors never see the button", async ({ page }) => {
  await page.goto("/admin/questions");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin%2Fquestions$/);
  await expect(page.getByRole("button", { name: button })).toHaveCount(0);

  await page.goto("/login");
  await page.getByLabel("Email").fill(student.email);
  await page.getByLabel("Password").fill(student.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/my-courses$/);
  await page.goto("/admin/questions");
  await expect(page.getByRole("heading", { name: "Question Bank" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: button })).toHaveCount(0);
});
