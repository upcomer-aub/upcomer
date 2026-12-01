import Link from "next/link";
import { aiExamPipelineEnabled } from "@/lib/ai-exam-bank";
import { PendingSubmitButton } from "@/components/pending-submit-button";
import { requireAdmin } from "@/lib/auth";
import { processingReason } from "@/lib/exam-processing";
import { getQuestionBankOverview } from "@/lib/question-bank";
import { rebuildQuestionBankAction } from "@/lib/question-bank-actions";
import { refreshQuestionScreenshotsAction } from "@/lib/question-preview-actions";

export const dynamic = "force-dynamic";

const errors: Record<string, string> = {
  not_found: "That course doesn't exist anymore.",
  unexpected: "The questions could not be grouped. Please try again.",
  screenshots_failed: "The question screenshots could not be refreshed. Please try again.",
};

type Search = { rebuilt?: string; groups?: string; error?: string; screenshots?: string; filled?: string; unchanged?: string; noMatch?: string; fileMissing?: string };
const count = (value?: string) => Number(value) || 0;

export default async function AdminQuestionsPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireAdmin("/admin/questions");
  const { rebuilt, groups, error, screenshots, filled, unchanged, noMatch, fileMissing } = await searchParams;
  const courses = await getQuestionBankOverview(aiExamPipelineEnabled());
  const rebuiltCourse = courses.find(course => course.id === rebuilt);
  const refreshedCourse = courses.find(course => course.id === screenshots);
  return <><Link className="back" href="/admin/catalog">← Back to catalog</Link><span className="eyebrow">Admin</span><h1>Question Bank</h1>
    <p className="muted">Regroup and rank also cleans recognized exam instructions from existing entries, preserves admin edits and exclusions, and rebuilds the rankings. Use Correct Questions to review ambiguous entries.</p>
    <p className="muted">Extracted questions are grouped and ranked after each paper is processed. Regroup a course here after fixing its papers or questions.</p>
    {error && <p className="notice error" role="alert">{errors[error] ?? processingReason(error, errors.unexpected)}</p>}
    {rebuiltCourse && <p className="notice" role="status">Regrouped {rebuiltCourse.code}: {Number(groups) || 0} distinct questions. <Link href={`/courses/${rebuiltCourse.id}/questions`}>Open its question bank</Link></p>}
    {refreshedCourse && <p className="notice" role="status">Refreshed question screenshots for {refreshedCourse.code}: {count(filled)} filled, {count(unchanged)} unchanged, {count(noMatch)} not found in their PDF, {count(fileMissing)} with their PDF missing.</p>}
    {courses.length ? <ul className="list catalog-list">{courses.map(course => <li className="card" key={course.id}>
      <span className="eyebrow">{course.code}</span><h3>{course.name}</h3>
      <p className="muted">{course.questions} {course.questions === 1 ? "question" : "questions"} from {course.papers} {course.papers === 1 ? "paper" : "papers"} · {course.groupCount} distinct</p>
      <form action={rebuildQuestionBankAction}>
        <input type="hidden" name="courseId" value={course.id} />
        <button className="button" type="submit" aria-label={`Regroup and rank ${course.code}`}>Regroup and rank</button>
      </form>
      <form action={refreshQuestionScreenshotsAction}>
        <input type="hidden" name="courseId" value={course.id} />
        <PendingSubmitButton className="button" label="Refresh question screenshots" ariaLabel={`Refresh question screenshots for ${course.code}`}
          pendingLabel="Refreshing…" pendingAriaLabel={`Refreshing question screenshots for ${course.code}`} />
      </form>
      <p className="catalog-links"><Link href={`/admin/questions/${encodeURIComponent(course.id)}`} aria-label={`Correct questions in ${course.code}`}>Correct questions</Link>{" · "}<Link href={`/admin/answer-keys/${encodeURIComponent(course.id)}`} aria-label={`Answer keys for ${course.code}`}>Answer keys</Link></p>
    </li>)}</ul> : <p className="card muted">No questions have been extracted yet.</p>}
  </>;
}
