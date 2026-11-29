import { expect as baseExpect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { configureLogger } from "@/lib/logger";
import { rebuildQuestionBank } from "@/lib/question-bank";

const expect = baseExpect.configure({ timeout: 15_000 });

// Fix list L1 (US-28 / US-31): in a course whose exam papers have no topic, the personal order, weak-topic practice and
// question practice pages say a personal order isn't available yet and never link to "Rate your topics" (whose page would
// have nothing to rate). The spec makes one course with two untagged papers and one student; both are deleted at the end
// (the course takes its papers, questions and groups with it).
const stamp = String(Date.now()).slice(-8);
const courseId = `qa-untagged-${stamp}`;
const password = "password123";
const student = { id: `qa-unt-${stamp}`, email: `qa-unt-${stamp}@mail.aub.edu`, name: "Untagged Course Student" };
// A student with activity: learning profile rows and practice outcomes kept from when the papers were tagged (like a
// student who practised before an admin removed the topics). Deleted with the course and the user at the end.
const active = { id: `qa-unt-a-${stamp}`, email: `qa-unt-a-${stamp}@mail.aub.edu`, name: "Untagged Course Active Student" };
const texts = ["Explain the TCP three-way handshake.", "What is the purpose of a DNS MX record?", "Compare Go-Back-N with Selective Repeat retransmission."];

const db = new PrismaClient();
test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  configureLogger({ persist: false });
  const passwordHash = await bcrypt.hash(password, 10);
  await db.user.createMany({ data: [student, active].map(user => ({ ...user, passwordHash })) });
  await db.course.create({ data: { id: courseId, code: `QU${stamp}`, name: `Untagged Course ${stamp}`, facultyId: "faculty-eng" } });
  for (const year of [2024, 2025]) {
    await db.courseFile.create({ data: {
      id: `${courseId}-${year}`, courseId, title: `Exam ${year} ${stamp}`, year, topic: null, examType: "FINAL", category: "EXAM",
      originalFileName: "eece350-final-2025.pdf", storageKey: "eece350-final-2025.pdf", mimeType: "application/pdf",
      questions: { create: texts.map((text, index) => ({ number: index + 1, text })) },
    } });
  }
  expect(await rebuildQuestionBank(courseId)).toMatchObject({ ok: true });
  await db.learningTopic.createMany({ data: [
    { userId: active.id, courseId, topicKey: "transport layer", topic: "Transport layer", weakness: 0.9, incorrectCount: 3 },
    { userId: active.id, courseId, topicKey: "network and link layer", topic: "Network and link layer", weakness: 0.7, incorrectCount: 1 },
  ] });
  await db.learningEvent.createMany({ data: [1, 2, 3, 4].map(index => ({
    userId: active.id, courseId, source: "QUESTION_BANK" as const, eventId: `qa-unt-ev-${stamp}-${index}`, targetKey: `qa-unt-target-${index}`,
    topicKey: index === 4 ? "network and link layer" : "transport layer", topic: index === 4 ? "Network and link layer" : "Transport layer", correct: false,
  })) });
});
test.afterAll(async () => {
  try {
    await db.$transaction([
      db.course.deleteMany({ where: { id: courseId } }),
      db.session.deleteMany({ where: { userId: { in: [student.id, active.id] } } }),
      db.user.deleteMany({ where: { id: { in: [student.id, active.id] } } }),
    ]);
  } finally {
    await db.$disconnect();
  }
});

async function logIn(page: Page, email = student.email) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/my-courses$/);
}
const rateTopics = (page: Page) => page.getByRole("main").getByRole("link", { name: "Rate your topics" });

test("no page of an untagged course sends the student to rate topics", async ({ page }) => {
  await logIn(page);

  await page.goto(`/courses/${courseId}/exam?order=personal`);
  await expect(page.getByRole("note").filter({ hasText: "This course's papers aren't tagged with topics yet, so a personal order isn't available yet." })).toBeVisible();
  await expect(page.locator('[id^="question-"]').first()).toBeVisible();
  await expect(rateTopics(page)).toHaveCount(0);

  await page.goto(`/courses/${courseId}/exam`);
  await expect(page.getByRole("heading", { name: "Upcomer Exam" })).toBeVisible();
  await expect(rateTopics(page)).toHaveCount(0);

  await page.goto(`/courses/${courseId}/practice/weak-topics`);
  await expect(page.getByRole("note").filter({ hasText: "This course's papers aren't tagged with topics yet, so this set can't focus on weak topics yet." })).toBeVisible();
  await expect(rateTopics(page)).toHaveCount(0);

  await page.goto(`/courses/${courseId}/practice`);
  await expect(page.getByRole("heading", { name: "Question practice" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Your topics" })).toBeVisible();
  await expect(rateTopics(page)).toHaveCount(0);
});

test("a student with an old learning profile gets the same notice, and the page does not claim a personal order", async ({ page }) => {
  expect(await db.learningTopic.count({ where: { userId: active.id, courseId } })).toBe(2);
  expect(await db.learningEvent.count({ where: { userId: active.id, courseId } })).toBe(4);
  await logIn(page, active.email);
  await page.goto(`/courses/${courseId}/exam?order=personal`);
  await expect(page.getByRole("note").filter({ hasText: "This course's papers aren't tagged with topics yet, so a personal order isn't available yet." })).toBeVisible();
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: /^Your order/ })).toHaveCount(0);
  await expect(main).not.toContainText("Ordered with your learning profile");
  await expect(main).not.toContainText("in your personal order");
  await expect(main).not.toContainText("Why this priority?");
  await expect(main).toContainText("the most likely first");
  await expect(rateTopics(page)).toHaveCount(0);
  await expect(page.locator('[id^="question-"]').first()).toBeVisible();
});
