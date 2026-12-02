import { expect as baseExpect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { unlink } from "node:fs/promises";
import path from "node:path";
import { logInAsAdmin } from "./fixtures";

const expect = baseExpect.configure({ timeout: 15_000 });

// Task 2 (feature design): each action sits where the user already is, and each role only sees what it can do.
// The spec makes one student and one throwaway course, and deletes them at the end with every file in that course and its
// stored copy. It looks things up by stamped titles, never by counts.
const stamp = String(Date.now()).slice(-8);
const password = "task2-pass-123";
const student = { id: `qa-t2-student-${stamp}`, email: `qa-t2-student-${stamp}@mail.aub.edu`, name: "Task Two Student" };
const courseId = `qa-t2-course-${stamp}`;
const courseCode = `TT${stamp}`;
const db = new PrismaClient();

test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  await db.user.create({ data: { ...student, passwordHash: await bcrypt.hash(password, 10) } });
  await db.course.create({ data: { id: courseId, code: courseCode, name: `Task Two Course ${stamp}`, facultyId: "faculty-eng" } });
});
test.afterAll(async () => {
  try {
    const files = await db.courseFile.findMany({ where: { courseId }, select: { id: true, storageKey: true } });
    const root = path.resolve(process.env.FILE_STORAGE_ROOT || "public/uploads");
    for (const { storageKey } of files) {
      // Only ever delete upload copies, never the committed fixtures next to them.
      const file = path.resolve(root, storageKey);
      if (!/^(exams|materials)\/[^/\\]+$/.test(storageKey) || !file.startsWith(root + path.sep)) continue;
      await unlink(file).catch(error => { if (error.code !== "ENOENT") throw error; });
    }
    await db.$transaction([
      db.courseFile.deleteMany({ where: { courseId } }),
      db.userCourse.deleteMany({ where: { courseId } }),
      db.course.deleteMany({ where: { id: courseId } }),
      db.session.deleteMany({ where: { userId: student.id } }),
      db.user.deleteMany({ where: { id: student.id } }),
    ]);
  } finally {
    await db.$disconnect();
  }
});

async function logInAsStudent(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(student.email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/my-courses$/);
}

test("C1: a student shares a material from inside the course, with the course already chosen, and it waits for review", async ({ page }) => {
  const title = `Shared From Course ${stamp}`;
  await logInAsStudent(page);
  await page.goto(`/courses/${courseId}`);
  await page.getByRole("link", { name: "Share a material" }).click();
  await expect(page).toHaveURL(`/submit?courseId=${courseId}&category=MATERIAL`);
  await expect(page.locator('select[name="courseId"]')).toHaveValue(courseId);
  await expect(page.getByRole("radio", { name: "Course material" })).toBeChecked();
  await expect(page.getByRole("link", { name: `Back to ${courseCode}` })).toHaveAttribute("href", `/courses/${courseId}`);
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("File").setInputFiles("public/uploads/eece350-network-models.pdf");
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page).toHaveURL(/\/my-submissions\?submitted=1$/);
  await expect(page.getByRole("article").filter({ hasText: title })).toContainText("Pending review");
  expect(await db.courseFile.findFirst({ where: { courseId, title }, select: { status: true, submittedById: true } })).toEqual({ status: "PENDING", submittedById: student.id });
});

test("C3: the queue says when a pending exam has no questions, and Publish and Upload say what processing did", async ({ page }) => {
  // A committed fixture with text but no numbered questions (fix list A1).
  const noQuestions = "public/uploads/eece330-final-2025.pdf";
  const title = `No Questions Exam ${stamp}`;
  await logInAsStudent(page);
  await page.goto(`/submit?courseId=${courseId}&category=EXAM`);
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("File").setInputFiles(noQuestions);
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page).toHaveURL(/\/my-submissions\?submitted=1$/);

  await page.context().clearCookies();
  await logInAsAdmin(page);
  await page.goto("/admin/submissions");
  const item = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
  await expect(item.getByRole("note")).toContainText("Question check: No numbered questions were found in this PDF.");
  await item.getByRole("button", { name: `Publish ${title} without questions` }).click();
  // Next.js keeps an empty route announcer with role="alert" on every page, so the notice is found by its text.
  const alert = page.getByRole("alert").filter({ hasText: "Published. The file is on its course page now, but no questions were extracted from it" });
  await expect(alert).toBeVisible();
  await expect(alert.getByRole("link", { name: "Open exam processing" })).toHaveAttribute("href", "/admin/processing");

  // The admin upload form says the same instead of only "Uploaded".
  await page.goto(`/admin/uploads/exams?courseId=${courseId}`);
  await page.getByLabel("Title").fill(`Admin No Questions ${stamp}`);
  await page.getByLabel("File").setInputFiles(noQuestions);
  await page.getByRole("button", { name: "Upload exam" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "No questions were extracted from this exam: No numbered questions were found in this PDF." })).toBeVisible();
  await expect(page.getByRole("status")).toContainText(`Uploaded “Admin No Questions ${stamp}”`);
});

test("C4: a paper that failed because of the file offers Replace file beside Retry", async ({ page }) => {
  // The exam published without questions in the C3 test (the spec runs in order).
  const title = `No Questions Exam ${stamp}`;
  await logInAsAdmin(page);
  await page.goto("/admin/processing");
  const item = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
  await expect(item).toContainText("Reason: No numbered questions were found in this PDF.");
  await expect(item.getByRole("button", { name: "Retry" })).toBeVisible();
  await item.getByRole("link", { name: `Replace the file of ${title}` }).click();
  await expect(page).toHaveURL(/\/admin\/files\/[^/]+\/manage$/);
  await expect(page.getByRole("heading", { name: "Replace or remove file" })).toBeVisible();
});

test("C5: the header's Log in brings a visitor back to the course they were on", async ({ page }) => {
  await page.goto(`/courses/${courseId}`);
  await page.getByRole("navigation", { name: "Account" }).getByRole("link", { name: "Log in" }).click();
  await expect(page).toHaveURL(`/login?next=${encodeURIComponent(`/courses/${courseId}`)}`);
  await expect(page.getByText("Log in to go back to the page you were on.")).toBeVisible();
  await page.getByLabel("Email").fill(student.email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(`/courses/${courseId}`);
});

test("C6: once a course is in My Courses, its page says so instead of offering Add again", async ({ page }) => {
  await logInAsStudent(page);
  await page.goto(`/courses/${courseId}`);
  await page.getByRole("button", { name: "Add to My Courses" }).click();
  await expect(page.getByText("Added to My Courses.")).toBeVisible();
  await page.goto(`/courses/${courseId}`);
  await expect(page.getByRole("button", { name: "Add to My Courses" })).toHaveCount(0);
  await page.getByRole("status").filter({ hasText: "In My Courses" }).getByRole("link", { name: "Open My Courses" }).click();
  await expect(page).toHaveURL(/\/my-courses$/);
});

test("C7: the admin home says what waits in each queue, and admin pages lead back to it", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto("/admin");
  const submissions = page.locator("section").filter({ has: page.getByRole("heading", { name: "Submissions", exact: true }) });
  await expect(submissions).toContainText(/\d+ waiting|Nothing waiting/);
  for (const path of ["/admin/submissions", "/admin/reports", "/admin/advice-reports", "/admin/files", "/admin/questions", "/admin/monitoring", "/admin/uploads", "/admin/processing"]) {
    await page.goto(path);
    await expect(page.getByRole("link", { name: "← Admin" })).toHaveAttribute("href", "/admin");
  }
});

test("C8: a student removes a course from My Courses and from the course page, and can add it back (US-07)", async ({ page }) => {
  const myCourse = page.locator("article").filter({ has: page.getByText(courseCode, { exact: true }) });
  await logInAsStudent(page);
  // In My Courses from the C6 test, or added here when this test runs alone.
  await page.goto(`/courses/${courseId}`);
  const add = page.getByRole("button", { name: "Add to My Courses" });
  if (await add.count()) { await add.click(); await expect(page.getByText("Added to My Courses.")).toBeVisible(); }

  // Removed from My Courses: it disappears from the list, with a way to add it back.
  await page.goto("/my-courses");
  await expect(myCourse).toHaveCount(1);
  await myCourse.getByRole("button", { name: `Remove ${courseCode} from My Courses` }).click();
  await expect(page).toHaveURL(`/my-courses?removed=${courseId}`);
  await expect(page.getByRole("status").filter({ hasText: `Removed ${courseCode} from My Courses.` })).toBeVisible();
  await expect(myCourse).toHaveCount(0);
  expect(await db.userCourse.count({ where: { userId: student.id, courseId } })).toBe(0);

  // Added back, then removed from the course page: "Add to My Courses" is back.
  await page.getByRole("button", { name: `Add ${courseCode} back to My Courses` }).click();
  await expect(page).toHaveURL(`/courses/${courseId}?added=1`);
  await page.getByRole("button", { name: `Remove ${courseCode} from My Courses` }).click();
  await expect(page).toHaveURL(`/courses/${courseId}?removed=1`);
  await expect(page.getByRole("status").filter({ hasText: `Removed ${courseCode} from My Courses.` })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to My Courses" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Remove / })).toHaveCount(0);
  await page.goto("/my-courses");
  await expect(myCourse).toHaveCount(0);
});

test("C2: an admin uploads from the course and never gets the review form", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto(`/courses/${courseId}`);
  await expect(page.getByRole("link", { name: /^Share an? / })).toHaveCount(0);
  await page.getByRole("link", { name: "Upload an exam" }).click();
  await expect(page).toHaveURL(`/admin/uploads/exams?courseId=${courseId}`);
  await expect(page.locator('select[name="courseId"]')).toHaveValue(courseId);
  // The student review form sends an admin to the admin upload page for the same course and category.
  await page.goto(`/submit?courseId=${courseId}&category=MATERIAL`);
  await expect(page).toHaveURL(`/admin/uploads/materials?courseId=${courseId}`);
  await page.goto("/my-courses");
  await expect(page.getByRole("link", { name: "Submit an exam or material" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Upload an exam or material" })).toHaveAttribute("href", "/admin/uploads");
});
