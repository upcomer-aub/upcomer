import { expect as baseExpect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { configureLogger } from "@/lib/logger";
import { rebuildQuestionBank } from "@/lib/question-bank";

const expect = baseExpect.configure({ timeout: 15_000 });

// Fix list L2 (US-21 / US-23): far down the Upcomer Exam, Mark done and Send report bring the student back to the same
// question, the report's outcome is shown in that question's card (not only at the top of the page), and the buttons say
// Saving… / Sending… while the server works. The spec makes one course with fifteen distinct questions (a long page) and one
// student; both are deleted at the end (the course takes its papers, questions, groups, marks and reports with it).
const stamp = String(Date.now()).slice(-8);
const courseId = `qa-cardfb-${stamp}`;
const password = "password123";
const student = { id: `qa-cfb-${stamp}`, email: `qa-cfb-${stamp}@mail.aub.edu`, name: "Card Feedback Student" };
const topics = ["the TCP handshake", "DNS caching", "BGP route selection", "ARP spoofing", "HTTP keep-alive", "TLS certificate chains", "UDP checksums",
  "IPv6 extension headers", "NAT traversal", "hidden terminals in Wi-Fi", "OSPF areas", "ICMP redirects", "VLAN tagging", "QUIC streams", "SMTP relays"];

const db = new PrismaClient();
test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  configureLogger({ persist: false });
  await db.user.create({ data: { ...student, passwordHash: await bcrypt.hash(password, 10) } });
  await db.course.create({ data: { id: courseId, code: `QF${stamp}`, name: `Card Feedback ${stamp}`, facultyId: "faculty-eng" } });
  await db.courseFile.create({ data: {
    id: `${courseId}-2025`, courseId, title: `Exam 2025 ${stamp}`, year: 2025, examType: "FINAL", category: "EXAM",
    originalFileName: "eece350-final-2025.pdf", storageKey: "eece350-final-2025.pdf", mimeType: "application/pdf",
    questions: { create: topics.map((topic, index) => ({ number: index + 1, text: `Explain ${topic} in detail, with an example, its trade-offs, and how it fails in practice.` })) },
  } });
  expect(await rebuildQuestionBank(courseId)).toMatchObject({ ok: true, groupCount: topics.length });
});
test.afterAll(async () => {
  try {
    await db.$transaction([
      db.course.deleteMany({ where: { id: courseId } }),
      db.session.deleteMany({ where: { userId: student.id } }),
      db.user.deleteMany({ where: { id: student.id } }),
    ]);
  } finally {
    await db.$disconnect();
  }
});

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(student.email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/my-courses$/);
}
const exam = `/courses/${courseId}/exam`;
const question = (page: Page, position: number) => page.locator(`#question-${position}`);
// Holds each form post to the exam for a moment, like a slow server, so the pending state can be seen.
const slowPosts = (page: Page) => page.route(`**${exam}*`, async route => {
  if (route.request().method() === "POST") await new Promise(resolve => setTimeout(resolve, 1500));
  await route.continue();
});
async function sendReport(page: Page, position: number) {
  const card = question(page, position);
  await card.scrollIntoViewIfNeeded();
  await card.getByText(`Report a problem with question ${position}`).click();
  await card.getByRole("radio", { name: /The text is wrong/ }).check();
  await card.getByRole("button", { name: `Send report on question ${position}` }).click();
}

test("Mark done far down the page says Saving…, then comes back to the same question", async ({ page }) => {
  await logIn(page);
  await page.goto(exam);
  await slowPosts(page);
  const card = question(page, 12);
  await card.scrollIntoViewIfNeeded();
  await card.getByRole("button", { name: "Mark question 12 done" }).click();
  const saving = card.getByRole("button", { name: "Saving question 12 as done" });
  await expect(saving).toBeDisabled();
  await expect(saving).toHaveText("Saving…");
  await expect(page).toHaveURL(new RegExp(`${exam}\\?exam=final&at=12(#question-12)?$`));
  await expect(card).toContainText("✓ Done");
  await expect(card).toBeInViewport();
  await expect(card.getByRole("button", { name: "Undo done on question 12" })).toBeEnabled();
});

test("Send report far down the page says Sending…, then shows the outcome in that question's card, in view", async ({ page }) => {
  await logIn(page);
  await page.goto(exam);
  await slowPosts(page);
  await sendReport(page, 13);
  const sending = question(page, 13).getByRole("button", { name: "Sending report on question 13" });
  await expect(sending).toBeDisabled();
  await expect(sending).toHaveText("Sending…");
  await expect(page).toHaveURL(new RegExp(`${exam}\\?exam=final&reported=1&at=13(#question-13)?$`));
  const card = question(page, 13);
  await expect(card.getByRole("status").filter({ hasText: "Thanks, your report was sent. An admin will check the question." })).toBeVisible();
  await expect(card).toBeInViewport();
  // Shown once, in the card: not also at the top of the page.
  await expect(page.getByText("Thanks, your report was sent.")).toHaveCount(1);

  // The reported question offers no second report (fix list S3): its card says so instead of showing the form.
  await expect(card.getByText("Report a problem with question 13")).toHaveCount(0);
  await page.goto(exam);
  await expect(question(page, 13)).toContainText("You reported this question. An admin will check it.");
  await expect(question(page, 13).getByText("Report a problem with question 13")).toHaveCount(0);
});
