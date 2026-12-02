import { expect as baseExpect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { configureLogger } from "@/lib/logger";
import { rebuildQuestionBank } from "@/lib/question-bank";
import { logInAsAdmin } from "./fixtures";

const expect = baseExpect.configure({ timeout: 15_000 });

// "Which exam?" first: a course with an Exam 1 paper and two Final papers offers both on its course page; each type's
// Upcomer Exam shows only that type's questions, with that type's counts; a Mock Final uses only Final questions, as
// text; and an admin upload of a file named as a Final pre-selects Final. The spec makes its own course and student and
// deletes them at the end, with their papers (including the Exam 1 paper), questions, groups and mock exams. The upload is
// never submitted, so it saves nothing. The database is shared with the live site, which can't read EXAM_1 rows: the
// cleanup runs even when a test fails, and checks that no row is left.
const stamp = String(Date.now()).slice(-8);
const courseId = `qa-types-${stamp}`;
const code = `QT${stamp}`;
const password = "password123";
const student = { id: `qa-types-s-${stamp}`, email: `qa-types-s-${stamp}@mail.aub.edu`, name: "Types Student" };
const HANDSHAKE = "Explain the TCP three-way handshake.";
const SOCKET = "Define a socket.";
const SLOW_START = "Compare TCP slow start with congestion avoidance.";
const ARP = "What does ARP do on a local network?";
const papers: Array<[string, "EXAM_1" | "FINAL", number, string[]]> = [
  ["exam1-2024", "EXAM_1", 2024, [SOCKET, ARP]],
  ["final-2024", "FINAL", 2024, [HANDSHAKE, SOCKET]],
  ["final-2025", "FINAL", 2025, [HANDSHAKE, SLOW_START]],
];

const db = new PrismaClient();
test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  configureLogger({ persist: false });
  await db.user.create({ data: { ...student, passwordHash: await bcrypt.hash(password, 10) } });
  await db.course.create({ data: { id: courseId, code, name: `Type Choice Course ${stamp}`, facultyId: "faculty-eng" } });
  for (const [suffix, examType, year, texts] of papers) {
    await db.courseFile.create({ data: {
      id: `${courseId}-${suffix}`, courseId, title: `${suffix} ${stamp}`, year, examType, topic: "Networking", category: "EXAM",
      originalFileName: "eece350-final-2025.pdf", storageKey: "eece350-final-2025.pdf", mimeType: "application/pdf",
      questions: { create: texts.map((text, index) => ({ number: index + 1, text })) },
    } });
  }
  expect((await rebuildQuestionBank(courseId)).ok).toBe(true);
});
test.afterAll(async () => {
  try {
    await db.$transaction([
      db.course.deleteMany({ where: { id: courseId } }),
      db.session.deleteMany({ where: { userId: student.id } }),
      db.user.deleteMany({ where: { id: student.id } }),
    ]);
    // Nothing of the spec is left, above all no Exam 1 paper (the live site's old code can't read one).
    expect(await db.courseFile.count({ where: { courseId } })).toBe(0);
    expect(await db.mockExam.count({ where: { OR: [{ courseId }, { userId: student.id }] } })).toBe(0);
  } finally {
    await db.$disconnect();
  }
});

const course = `/courses/${courseId}`;
const items = (page: Page) => page.locator("li[data-tier]");
const shown = async (page: Page) => (await items(page).locator(":scope > p:first-of-type").allInnerTexts()).map(text => text.trim());
const choice = (page: Page) => page.getByRole("navigation", { name: "Which exam are you studying for?" });

test("the course page asks which exam first, with each type's paper count", async ({ page }) => {
  await page.goto(course);
  await expect(choice(page).getByRole("link")).toHaveText(["Exam 1 · 1 paper", "Final · 2 papers"]);
  // No type chosen yet: the Upcomer Exam link asks there too.
  await expect(page.getByRole("link", { name: "Open Upcomer Exam" })).toHaveAttribute("href", `${course}/exam`);
  await choice(page).getByRole("link", { name: "Final · 2 papers" }).click();
  await expect(page).toHaveURL(new RegExp(`${course}\\?exam=final$`));
  await expect(choice(page).getByRole("link", { name: "Final · 2 papers" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: "Open Upcomer Exam" })).toHaveAttribute("href", `${course}/exam?exam=final`);
  await expect(page.getByRole("link", { name: "Generate a Mock Exam" })).toHaveAttribute("href", `${course}/mock-exams?exam=final`);
});

test("each type's Upcomer Exam shows only that type's questions, with that type's counts", async ({ page }) => {
  await page.goto(`${course}/exam`);
  await expect(choice(page)).toBeVisible();
  await expect(items(page)).toHaveCount(0);

  await page.goto(`${course}/exam?exam=final`);
  await expect(page.getByText(/^3 distinct questions from 2 previous exams/)).toBeVisible();
  // The handshake is in both Finals, so it comes first; the socket question counts once (one Final), not twice.
  expect((await shown(page))[0]).toBe(HANDSHAKE);
  expect((await shown(page)).sort()).toEqual([HANDSHAKE, SLOW_START, SOCKET].sort());
  await expect(items(page).first()).toContainText("Appeared in 2 of 2 papers");
  await expect(page.locator("main")).not.toContainText(ARP);

  // The switch goes to the other type.
  await choice(page).getByRole("link", { name: "Exam 1 · 1 paper" }).click();
  await expect(page).toHaveURL(new RegExp(`${course}/exam\\?exam=exam-1$`));
  await expect(page.getByText(/^2 distinct questions from 1 previous exam\b/)).toBeVisible();
  expect((await shown(page)).sort()).toEqual([ARP, SOCKET].sort());
  await expect(items(page).first()).toContainText("Appeared in 1 of 1 paper");
  await expect(page.locator("main")).not.toContainText(HANDSHAKE);

  // An exam the course has no papers of is ignored, and the page asks again.
  await page.goto(`${course}/exam?exam=midterm`);
  await expect(page.locator("main").getByRole("status")).toHaveText("The exam in the address isn't valid, so it was ignored. Choose one below.");
  await expect(items(page)).toHaveCount(0);
});

test("a Mock Final uses only Final questions, shown as text", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(student.email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/my-courses$/);

  await page.goto(`${course}/mock-exams`);
  await expect(choice(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Generate mock exam" })).toHaveCount(0);
  await choice(page).getByRole("link", { name: "Final · 2 papers" }).click();
  await expect(page.getByRole("combobox", { name: /^Exam/ })).toHaveValue("FINAL");
  await expect(page.getByRole("checkbox", { name: "Networking (3 questions)" })).toBeVisible();
  await page.getByLabel("Number of questions").fill("3");
  await page.getByRole("button", { name: "Generate mock exam" }).click();

  await expect(page.getByRole("heading", { name: "Mock Final · 3 questions", level: 1 })).toBeVisible();
  const questions = page.locator("ol.question-list > li");
  await expect(questions).toHaveCount(3);
  expect((await questions.locator("p:first-of-type").allTextContents()).map(text => text.trim()).sort()).toEqual([HANDSHAKE, SLOW_START, SOCKET].sort());
  await expect(questions.locator("img")).toHaveCount(0);
  expect(await db.mockExam.findFirst({ where: { courseId, userId: student.id }, select: { examType: true } })).toEqual({ examType: "FINAL" });

  // The list starts the exam's entry the same way.
  await page.goto(`${course}/mock-exams?exam=final`);
  await expect(page.getByRole("link", { name: /^Mock Final · 3 questions · / })).toBeVisible();
});

test("an admin upload of a file named as a Final pre-selects Final, and says where it was found", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto(`/admin/uploads/exams?courseId=${courseId}`);
  await page.getByLabel("File").setInputFiles({ name: `${code}-Final-2025.pdf`, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") });
  await expect(page.getByLabel("Exam type")).toHaveValue("FINAL");
  await expect(page.getByTestId("exam-type-detected")).toHaveText("Detected: Final (from the file name)");
  // Nothing was submitted, so nothing was saved.
  expect(await db.courseFile.count({ where: { courseId } })).toBe(papers.length);
});
