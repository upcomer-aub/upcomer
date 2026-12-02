import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ExamQuestion } from "@/lib/consolidated-exam";
import type { PracticeSet } from "@/lib/practice-set";

// Fix list L1 (US-28 / US-31): when none of a course's exam papers has a topic, the rating page has nothing to rate, so the
// Upcomer Exam's personal order, the weak-topic practice page and the practice page say so instead of sending the student
// to "Rate your topics". With tagged papers (and when the topic lookup fails) the links stay as they were.

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(), getCurrentUser: vi.fn(), getCourseById: vi.fn(), getCourseTopics: vi.fn(),
  getConsolidatedExam: vi.fn(), getCourseProgress: vi.fn(), getPersonalOrder: vi.fn(), getPracticeSet: vi.fn(),
  getLearningProfile: vi.fn(), questionFindMany: vi.fn(),
  notFound: vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); }),
}));
// A course whose papers have no exam type: no "Which exam?" choice, every paper counts (as before exam types).
vi.mock("@/lib/exam-type-choice", async importOriginal => ({ ...(await importOriginal<typeof import("@/lib/exam-type-choice")>()), getExamTypeChoices: vi.fn(async () => []) }));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound, redirect: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUser: mocks.requireUser, getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/courses", () => ({ getCourseById: mocks.getCourseById }));
vi.mock("@/lib/topic-confidence", () => ({ getCourseTopics: mocks.getCourseTopics }));
vi.mock("@/lib/consolidated-exam", () => ({ getConsolidatedExam: mocks.getConsolidatedExam }));
vi.mock("@/lib/question-progress", () => ({ getCourseProgress: mocks.getCourseProgress }));
vi.mock("@/lib/personal-order", async importOriginal => ({ ...(await importOriginal<object>()), getPersonalOrder: mocks.getPersonalOrder }));
vi.mock("@/lib/practice-set", async importOriginal => ({ ...(await importOriginal<object>()), getPracticeSet: mocks.getPracticeSet }));
vi.mock("@/lib/learning-profile", async importOriginal => ({ ...(await importOriginal<object>()), getLearningProfile: mocks.getLearningProfile }));
vi.mock("@/lib/db", () => ({ db: { question: { findMany: mocks.questionFindMany } } }));
vi.mock("@/lib/question-progress-actions", () => ({ markQuestionAction: vi.fn() }));
vi.mock("@/lib/question-report-actions", () => ({ reportQuestionAction: vi.fn() }));
vi.mock("@/app/courses/[courseId]/practice/actions", () => ({ recordPracticeAction: vi.fn() }));
import ConsolidatedExamPage from "@/app/courses/[courseId]/exam/page";
import PracticePage from "@/app/courses/[courseId]/practice/page";
import PracticeSetPage from "@/app/courses/[courseId]/practice/weak-topics/page";

const course = { id: "course-a", code: "EECE350", name: "Computer Networks", faculty: { name: "Engineering" }, professors: [] };
const student = { id: "student-1", role: "STUDENT" };
const question: ExamQuestion = {
  id: "g1", position: 1, rank: 1, text: "Question 1.", paperCount: 1, totalPapers: 1, tier: "LIKELY" as ExamQuestion["tier"],
  papers: [{ id: "p1", title: "Final 2024", year: 2024, examType: "FINAL", term: null, professor: null }],
} as ExamQuestion;
const frequencySet: PracticeSet = { mode: "frequency", available: 1, questions: [{ ...question, topic: null }], topics: [] };
const props = (searchParams: Record<string, string> = {}) => ({ params: Promise.resolve({ courseId: course.id }), searchParams: Promise.resolve(searchParams) });
const exam = (searchParams: Record<string, string> = {}) => ConsolidatedExamPage(props(searchParams)).then(renderToStaticMarkup);
const weakTopics = () => PracticeSetPage(props()).then(renderToStaticMarkup);
const practice = () => PracticePage(props()).then(renderToStaticMarkup);

const rateLink = 'href="/courses/course-a/confidence"';
const untaggedExam = "This course&#x27;s papers aren&#x27;t tagged with topics yet, so a personal order isn&#x27;t available yet.";
const untaggedSet = "This course&#x27;s papers aren&#x27;t tagged with topics yet, so this set can&#x27;t focus on weak topics yet.";

beforeEach(() => {
  mocks.requireUser.mockReset().mockResolvedValue(student);
  mocks.getCurrentUser.mockReset().mockResolvedValue(student);
  mocks.getCourseById.mockReset().mockResolvedValue(course);
  mocks.getCourseTopics.mockReset().mockResolvedValue([]);
  mocks.getConsolidatedExam.mockReset().mockResolvedValue({ totalPapers: 1, lowConfidence: true, questions: [question], sections: [{ tier: "LIKELY", questions: [question] }] });
  mocks.getCourseProgress.mockReset().mockResolvedValue(new Map());
  mocks.getPersonalOrder.mockReset().mockResolvedValue({ questions: [question], hasProfile: false });
  mocks.getPracticeSet.mockReset().mockResolvedValue(frequencySet);
  mocks.getLearningProfile.mockReset().mockResolvedValue(new Map());
  mocks.questionFindMany.mockReset().mockResolvedValue([{ id: "q1", groupId: "g1", file: { id: "p1", topic: null } }]);
});

describe("the Upcomer Exam in a course without tagged papers (L1)", () => {
  it("says a personal order isn't available yet, without the Rate your topics link", async () => {
    const html = await exam({ order: "personal" });
    expect(html).toContain(untaggedExam);
    expect(html).not.toContain("You have no learning profile for this course yet");
    expect(html).not.toContain(rateLink);
    expect(mocks.getCourseTopics).toHaveBeenCalledWith("course-a");
  });
  it("has no Rate your topics link in the frequency order either", async () => {
    const html = await exam();
    expect(html).not.toContain(rateLink);
    expect(html).not.toContain(untaggedExam);
  });
  it("keeps the links and the no-profile note when the course has tagged papers", async () => {
    mocks.getCourseTopics.mockResolvedValue([{ topicKey: "tcp", topic: "TCP" }]);
    const html = await exam({ order: "personal" });
    expect(html).toContain("You have no learning profile for this course yet, so this is the frequency order.");
    expect(html).toContain(rateLink);
    expect(html).not.toContain(untaggedExam);
  });
  it("keeps the links when the topic lookup fails, instead of failing the page", async () => {
    mocks.getCourseTopics.mockRejectedValue(new Error("read failed"));
    const html = await exam({ order: "personal" });
    expect(html).toContain(rateLink);
    expect(html).not.toContain(untaggedExam);
  });
  // A student with activity: profile rows kept from when the papers were tagged (getPersonalOrder says hasProfile: true and
  // returns its own order with explanations). Without tagged papers that profile can't order anything, so the page must
  // not claim a personal order.
  const reordered = { ...question, priorityExplanation: "Topic: Transport. Priority = …" };
  it("shows the notice and the frequency order for a student who already has a learning profile", async () => {
    mocks.getPersonalOrder.mockResolvedValue({ questions: [reordered], hasProfile: true });
    const html = await exam({ order: "personal" });
    expect(html).toContain(untaggedExam);
    expect(html).not.toContain("Ordered with your learning profile");
    expect(html).not.toContain(">Your order");
    expect(html).not.toContain("in your personal order");
    expect(html).not.toContain("Why this priority?");
    expect(html).toContain("the most likely first");
    expect(html).toContain('aria-labelledby="tier-LIKELY-1"');
    expect(html).not.toContain(rateLink);
  });
  it("keeps the personal order for that student when the course has tagged papers", async () => {
    mocks.getCourseTopics.mockResolvedValue([{ topicKey: "tcp", topic: "TCP" }]);
    mocks.getPersonalOrder.mockResolvedValue({ questions: [reordered], hasProfile: true });
    const html = await exam({ order: "personal" });
    expect(html).toContain("Ordered with your learning profile for this course.");
    expect(html).toContain("in your personal order");
    expect(html).toContain("Why this priority?");
    expect(html).not.toContain(untaggedExam);
  });
  it("keeps the personal order when the topic lookup fails, as before", async () => {
    mocks.getCourseTopics.mockRejectedValue(new Error("read failed"));
    mocks.getPersonalOrder.mockResolvedValue({ questions: [reordered], hasProfile: true });
    const html = await exam({ order: "personal" });
    expect(html).toContain("Ordered with your learning profile for this course.");
    expect(html).not.toContain(untaggedExam);
  });
  it("does not look up topics for a visitor", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    await exam();
    expect(mocks.getCourseTopics).not.toHaveBeenCalled();
  });
});

describe("weak-topic practice in a course without tagged papers (L1)", () => {
  it("says the set can't focus on weak topics yet, without the Rate your topics link", async () => {
    const html = await weakTopics();
    expect(html).toContain(untaggedSet);
    expect(html).not.toContain("You have no weak topics in this course yet");
    expect(html).not.toContain(rateLink);
    expect(html).toContain("Question 1.");
  });
  it("keeps the frequency note with the link when the course has tagged papers, or the lookup fails", async () => {
    for (const topics of [Promise.resolve([{ topicKey: "tcp", topic: "TCP" }]), Promise.reject(new Error("read failed"))]) {
      topics.catch(() => undefined);
      mocks.getCourseTopics.mockReturnValueOnce(topics);
      const html = await weakTopics();
      expect(html).toContain("You have no weak topics in this course yet");
      expect(html).toContain(rateLink);
      expect(html).not.toContain(untaggedSet);
    }
  });
});

describe("question practice in a course without tagged papers (L1)", () => {
  it("has no Rate your topics link; the other links stay", async () => {
    const html = await practice();
    expect(html).not.toContain(rateLink);
    expect(html).toContain('href="/courses/course-a/topics"');
    expect(html).toContain('href="/courses/course-a/exam?order=personal"');
  });
  it("keeps the link when the course has tagged papers, or the lookup fails", async () => {
    mocks.getCourseTopics.mockResolvedValueOnce([{ topicKey: "tcp", topic: "TCP" }]);
    expect(await practice()).toContain(rateLink);
    mocks.getCourseTopics.mockRejectedValueOnce(new Error("read failed"));
    expect(await practice()).toContain(rateLink);
  });
});
