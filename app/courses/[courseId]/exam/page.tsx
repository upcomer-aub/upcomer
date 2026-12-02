import Link from "next/link";
import { notFound } from "next/navigation";
import { ConsolidatedExamView, PersonalExamView, ReportNotice, type CardReportNotice } from "@/components/consolidated-exam";
import { ExamTypeChoice } from "@/components/exam-type-choice";
import { OrderSwitch } from "@/components/order-switch";
import { ProgressSummary } from "@/components/question-progress";
import { SourceLabel } from "@/components/source-label";
import { getCurrentUser } from "@/lib/auth";
import { getConsolidatedExam } from "@/lib/consolidated-exam";
import { getCourseById } from "@/lib/courses";
import { getExamTypeChoices, resolveExamChoice } from "@/lib/exam-type-choice";
import { MIN_CONFIDENT_PAPERS } from "@/lib/likelihood-tiers";
import { getPersonalOrder } from "@/lib/personal-order";
import { getCourseProgress } from "@/lib/question-progress";
import { getOpenReportedGroupIds } from "@/lib/question-reports";
import { getCourseTopics } from "@/lib/topic-confidence";
import { walkthroughLinkFilter } from "@/lib/walkthroughs";
import { progressMessage } from "@/lib/question-progress-rules";

export const dynamic = "force-dynamic";

export default async function ConsolidatedExamPage({ params, searchParams }: {
  params: Promise<{ courseId: string }>; searchParams: Promise<{ reported?: string; report_error?: string; progress_error?: string; at?: string; order?: string; exam?: string }>;
}) {
  const { courseId } = await params;
  const { reported, report_error: reportError, progress_error: progressError, at, order, exam: examParam } = await searchParams;
  const [course, user, choices] = await Promise.all([getCourseById(courseId), getCurrentUser(), getExamTypeChoices(courseId)]);
  if (!course) notFound();
  // Which exam the student is studying for (?exam=final): the exam counts only that type's papers. With several types and
  // none chosen (or one that isn't valid), the choice comes first instead of a mixed list. A course whose papers have no
  // type shows every paper, as before.
  const choice = resolveExamChoice(choices, examParam);
  const header = <><Link className="back" href={`/courses/${courseId}`}>← Back to {course.code}</Link><span className="eyebrow">{course.code}</span><h1>Upcomer Exam</h1>
    <SourceLabel kind="statistics">Tips are on the <Link href={`/courses/${courseId}/advice`}>Advice</Link> page (student opinion).</SourceLabel></>;
  const path = `/courses/${courseId}/exam`;
  if (choice.mode === "choose") return <>{header}
    <ExamTypeChoice choices={choices} invalid={choice.invalid} href={item => `${path}?exam=${item.slug}${order === "personal" ? "&order=personal" : ""}`} />
  </>;
  const examSlug = choice.mode === "type" ? choice.choice.slug : undefined;
  const exam = await getConsolidatedExam(courseId, choice.mode === "type" ? choice.choice.type : null);
  // The logged-in student's own marks (US-21); a visitor has none.
  const done = user && exam.questions.length ? new Set((await getCourseProgress(user.id, courseId)).keys()) : null;
  // The student's personal order (US-28); without a learning profile in the course it stays the frequency order.
  const personal = Boolean(done) && order === "personal";
  // Whether the course has topics to rate: without a tagged paper, "Rate your topics" would lead to a page with nothing to
  // rate. Asked for a logged-in student only; a failed read (logged by getCourseTopics) keeps the links as before.
  // Without AI, only questions with a stored walkthrough link to one (fix list L3); null links every question.
  // The questions the student already reported and an admin hasn't closed yet show no report form (fix list S3).
  const [personalOrder, tagged, walkthroughOnly, reportedGroups] = await Promise.all([
    user && personal ? getPersonalOrder(user.id, courseId, exam.questions) : null,
    done ? getCourseTopics(courseId).then(topics => topics.length > 0, () => true) : true,
    exam.questions.length ? walkthroughLinkFilter(exam.questions.flatMap(question => (question.sourceQuestionId ? [question.sourceQuestionId] : []))) : null,
    user && exam.questions.length ? getOpenReportedGroupIds(user.id, courseId) : undefined,
  ]);
  // The personal order applies only with a profile AND topic-tagged papers: a profile kept from when the papers were tagged
  // (or any profile, once no paper has a topic) can't order anything, so the page shows the frequency order and says why
  // (fix list L1). A failed topic lookup counts as tagged, as before.
  const profileApplies = Boolean(personalOrder?.hasProfile) && tagged;
  const shown = profileApplies && personalOrder ? personalOrder.questions : exam.questions;
  // A report's outcome goes in the reported question's card ("at"), where the student is (fix list L2); at the top of the
  // page only when the address names no question shown here.
  const atPosition = Number(at);
  const cardNotice: CardReportNotice | undefined = user && (reported || reportError) && shown.some(question => question.position === atPosition)
    ? { position: atPosition, reported, error: reportError } : undefined;
  const papers = `${exam.totalPapers} previous ${exam.totalPapers === 1 ? "exam" : "exams"}`;
  const route = examSlug ? `${path}?exam=${examSlug}` : path;
  // Topic ratings set the personal order (US-24); the link sits in the note when there is no profile, else under the switch.
  const rateTopics = <Link href={`/courses/${courseId}/confidence`}>Rate your topics</Link>;
  const noProfile = Boolean(personalOrder && !personalOrder.hasProfile);
  return <>{header}
    {/* The switch between the course's exam types, when it has more than one. */}
    {choice.mode === "type" && choices.length > 1 && <ExamTypeChoice choices={choices} current={choice.choice.type}
      href={item => `${path}?exam=${item.slug}${personal ? "&order=personal" : ""}`} />}
    {!cardNotice && <ReportNotice reported={reported} error={reportError} />}
    {progressError && <p className="notice error" role="alert">{progressMessage(progressError)}</p>}
    {exam.totalPapers === 0
      ? <p className="card muted">No exam papers have been processed for this course yet. Once they are, every distinct question will appear here once, the most likely first.</p>
      : !exam.questions.length
        ? <p className="card muted">This course&apos;s questions are still being prepared. Please check back later.</p>
        : <>
          <p className="muted">{exam.questions.length} distinct {exam.questions.length === 1 ? "question" : "questions"} from {papers}, {profileApplies ? "in your personal order" : "the most likely first"}. Each question is listed once.</p>
          {done && <OrderSwitch route={path} exam={examSlug} personal={personal} />}
          {done && !noProfile && tagged && <p className="muted">{rateTopics} to change your personal order.</p>}
          {done && <p className="muted"><Link href={`/courses/${courseId}/topics`}>See your strongest and weakest topics</Link></p>}
          {personal && !tagged
            ? <p className="muted" role="note">This course&apos;s papers aren&apos;t tagged with topics yet, so a personal order isn&apos;t available yet.</p>
            : noProfile && <p className="muted" role="note">You have no learning profile for this course yet, so this is the frequency order. {rateTopics} to get a personal order.</p>}
          {exam.lowConfidence && <p className="notice" role="note">Low confidence: these tiers are based on only {papers}. They become more reliable from {MIN_CONFIDENT_PAPERS} papers.</p>}
          {done && <ProgressSummary positions={shown} done={done} at={Number(at) || undefined} />}
          {!user && <p className="muted">Logged-in students can mark questions done, continue where they stopped, and see a personal order.</p>}
          {!user && <p className="muted"><Link href={`/login?next=${encodeURIComponent(route)}`}>Log in</Link> to report a question that is wrong or grouped wrongly.</p>}
          {profileApplies
            ? <PersonalExamView questions={shown} report={user ? { courseId, exam: examSlug, notice: cardNotice, reported: reportedGroups } : null} progress={done && { courseId, exam: examSlug, done, personal }} walkthrough={{ courseId, exam: examSlug, only: walkthroughOnly }} />
            : <ConsolidatedExamView sections={exam.sections} report={user ? { courseId, exam: examSlug, notice: cardNotice, reported: reportedGroups } : null} progress={done && { courseId, exam: examSlug, done, personal }} walkthrough={{ courseId, exam: examSlug, only: walkthroughOnly }} />}
        </>}
  </>;
}
