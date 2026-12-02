import Link from "next/link";
import { notFound } from "next/navigation";
import { WalkthroughGenerateForm, WalkthroughSteps, WalkthroughUnavailable } from "@/components/question-walkthrough";
import styles from "@/components/question-walkthrough.module.css";
import { SourceLabel } from "@/components/source-label";
import { requireUser } from "@/lib/auth";
import { getCourseById } from "@/lib/courses";
import { examTypeFromSlug, examTypeSlug } from "@/lib/file-metadata-rules";
import { canRetry, walkthroughMessage } from "@/lib/walkthrough-rules";
import { findOwnMockExam, getWalkthroughPage } from "@/lib/walkthroughs";
import { isAiConfigured } from "@/lib/ai-client";

export const dynamic = "force-dynamic";

// US-51 (Lea Tass): the step-by-step walkthrough of one past-exam question, for logged-in students. Only a question of a
// published exam paper of this course is found. Opening the page never calls the AI: it shows the stored walkthrough, or the
// form that makes one. The notice comes from a fixed reason code; the query value itself is never shown.
export default async function WalkthroughPage({ params, searchParams }: {
  params: Promise<{ courseId: string; questionId: string }>;
  searchParams: Promise<{ error?: string; mock?: string; exam?: string }>;
}) {
  const { courseId, questionId } = await params;
  const { error, mock, exam: examParam } = await searchParams;
  // Opened from one exam type's Upcomer Exam (?exam=final): the back link returns to it. Only a known slug is kept.
  const examType = examTypeFromSlug(examParam);
  const exam = examType ? examTypeSlug(examType) : undefined;
  const user = await requireUser(`/courses/${encodeURIComponent(courseId)}/questions/${encodeURIComponent(questionId)}/walkthrough`);
  const [course, data, fromMock] = await Promise.all([
    getCourseById(courseId), getWalkthroughPage(user.id, courseId, questionId),
    // Opened from a mock exam (fix list L3): the back link leads there, only when it is the student's own exam.
    typeof mock === "string" && mock ? findOwnMockExam(user.id, courseId, mock) : false,
  ]);
  if (!course || !data) notFound();
  const { question, walkthrough } = data;
  // Without AI nothing can be generated (fix list L3): the page says so up front instead of offering a Generate button.
  const aiAvailable = isAiConfigured();
  const failed = !walkthrough && aiAvailable && error ? error : undefined;
  const back = fromMock && mock
    ? <Link className="back" href={`/courses/${courseId}/mock-exams/${encodeURIComponent(mock)}`}>← Back to your mock exam</Link>
    : <Link className="back" href={`/courses/${courseId}/exam${exam ? `?exam=${exam}` : ""}`}>← Back to the Upcomer Exam</Link>;
  return <>{back}<span className="eyebrow">{course.code}</span>
    <h1>Step-by-step walkthrough</h1>
    <SourceLabel kind="ai" />
    <section className={`card ${styles.question}`} aria-labelledby="question-heading">
      <h2 id="question-heading" className="eyebrow">The question · {question.paperTitle}{question.year ? ` (${question.year})` : ""}{question.topic ? ` · ${question.topic}` : ""}</h2>
      <p className={styles.questionText}>{question.text}</p>
    </section>
    {failed && <p className="notice error" role="alert">{walkthroughMessage(failed)}</p>}
    {walkthrough
      ? <WalkthroughSteps steps={walkthrough.steps} createdAt={walkthrough.createdAt} />
      : !aiAvailable
        ? <WalkthroughUnavailable />
        : (!failed || canRetry(failed)) && <WalkthroughGenerateForm courseId={courseId} questionId={question.id} retry={Boolean(failed)} mock={fromMock ? mock : undefined} exam={fromMock ? undefined : exam} />}
  </>;
}
