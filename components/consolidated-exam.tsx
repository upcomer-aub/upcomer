import Link from "next/link";
import type { ExamPaper, ExamQuestion, ExamSection } from "@/lib/consolidated-exam";
import { examTypeLabel } from "@/lib/file-metadata-rules";
import { TIER_DESCRIPTIONS, TIER_LABELS } from "@/lib/likelihood-tiers";
import { reportMessage } from "@/lib/question-report-rules";
import { QuestionPdfPreview } from "@/components/question-pdf-preview";
import { MarkDoneForm } from "./mark-done";
import { ReportQuestionForm } from "./report-question";
import styles from "./consolidated-exam.module.css";
import paper from "./question-paper.module.css";

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

// Year and session are always shown, so a paper missing either is visible; type and professor only when set.
function paperDetails(paper: ExamPaper) {
  return [
    paper.year ? String(paper.year) : "Year unknown",
    paper.term?.name ?? "Session unknown",
    paper.examType && examTypeLabel(paper.examType),
    paper.professor?.name,
  ].filter(Boolean).join(" · ");
}

// The outcome of a question report (US-23): in the reported question's card, or at the top of the page when the address
// does not name a question on it. The error text comes from a fixed list; the query value itself is never shown.
export function ReportNotice({ reported, error }: { reported?: string; error?: string }) {
  if (error) return <p className="notice error" role="alert">{reportMessage(error)}</p>;
  if (reported) return <p className="notice" role="status">Thanks, your report was sent. An admin will check the question.</p>;
  return null;
}

// The report outcome to show in one question's card (fix list L2): the question the student reported ("at").
export type CardReportNotice = { position: number; reported?: string; error?: string };
// Set when the viewer can report a question (US-23): logged in, on the course's exam. `reported`: the questions the
// student already has an open report of, shown without the form (fix list S3).
// `exam`: the chosen exam type's slug (?exam=final), which the forms keep when they come back to the page.
type ReportTarget = { courseId: string; exam?: string; notice?: CardReportNotice; reported?: ReadonlySet<string> } | null | undefined;
// Set when the viewer is a logged-in student (US-21): the course, the questions they marked done, and whether the page
// shows their personal order (US-28).
type ProgressTarget = { courseId: string; exam?: string; done: ReadonlySet<string>; personal?: boolean } | null | undefined;
// Set when the page links each question to its step-by-step walkthrough (US-51); the walkthrough page asks visitors to log in.
// `only`: without AI, the source questions that have a stored walkthrough, the only ones linked (fix list L3); null or
// missing links every question.
// `exam`: the exam type's slug, so the walkthrough's back link returns to this type's Upcomer Exam.
type WalkthroughTarget = { courseId: string; exam?: string; only?: ReadonlySet<string> | null } | null | undefined;

function Question({ question, report, progress, walkthrough }: { question: ExamQuestion; report: ReportTarget; progress?: ProgressTarget; walkthrough?: WalkthroughTarget }) {
  return <li className="card" id={`question-${question.position}`} data-tier={question.tier}>
    <span className="eyebrow">Question {question.position}{" "}<span className={`${styles.badge} ${styles[question.tier]}`}>{TIER_LABELS[question.tier]}</span></span>
    {question.sourcePreview ? <QuestionPdfPreview preview={question.sourcePreview} text={question.text} /> : <p className={paper.paper}>{question.text}</p>}
    <p className="muted">Appeared in {question.paperCount} of {plural(question.totalPapers, "paper")}</p>
    {question.priorityExplanation && <details><summary>Why this priority?</summary><p className="muted">{question.priorityExplanation}</p></details>}
    <details className={styles.sources}>
      <summary>Show the {question.paperCount === 1 ? "source paper" : `${question.paperCount} source papers`}</summary>
      <ul aria-label={`Source papers of question ${question.position}`}>{question.papers.map(paper => <li key={paper.id}>
        <a href={`/files/${encodeURIComponent(paper.id)}`} target="_blank" rel="noopener noreferrer">{paper.title}</a>{" "}
        <span className="muted">{paperDetails(paper)}</span>
      </li>)}</ul>
    </details>
    {/* US-51: an AI-generated walkthrough of the question this card shows (logging in is asked for on the way). */}
    {walkthrough && question.sourceQuestionId && (!walkthrough.only || walkthrough.only.has(question.sourceQuestionId)) && <p className={styles.walkthrough}>
      <Link href={`/courses/${encodeURIComponent(walkthrough.courseId)}/questions/${encodeURIComponent(question.sourceQuestionId)}/walkthrough${walkthrough.exam ? `?exam=${walkthrough.exam}` : ""}`} aria-label={`Step-by-step walkthrough of question ${question.position}`}>Step-by-step walkthrough</Link>{" "}
      <span className="muted">(AI-generated)</span>
    </p>}
    {progress && <MarkDoneForm courseId={progress.courseId} groupId={question.id} position={question.position} done={progress.done.has(question.id)} personal={progress.personal} exam={progress.exam} />}
    {report?.notice?.position === question.position && <ReportNotice reported={report.notice.reported} error={report.notice.error} />}
    {report && (report.reported?.has(question.id)
      ? report.notice?.position !== question.position && <p className="muted">You reported this question. An admin will check it.</p>
      : <ReportQuestionForm courseId={report.courseId} groupId={question.id} position={question.position} exam={report.exam} />)}
  </li>;
}

export function ConsolidatedExamView({ sections, report, progress, walkthrough }: { sections: ExamSection[]; report?: ReportTarget; progress?: ProgressTarget; walkthrough?: WalkthroughTarget }) {
  return <>{sections.map(section => {
    const first = section.questions[0].position;
    const headingId = `tier-${section.tier}-${first}`;
    return <section className={styles.section} key={headingId} aria-labelledby={headingId}>
      <h2 id={headingId}>{TIER_LABELS[section.tier]} <span className={styles.count}>· {plural(section.questions.length, "question")}</span></h2>
      <p className="muted">{TIER_DESCRIPTIONS[section.tier]}</p>
      <ol className={`list ${styles.questions}`} start={first}>{section.questions.map(question => <Question key={question.id} question={question} report={report} progress={progress} walkthrough={walkthrough} />)}</ol>
    </section>;
  })}</>;
}

// The student's personal order (US-28): one list, their priorities first. Each question keeps its number and its tier
// badge from the frequency order, and the same mark and report forms.
export function PersonalExamView({ questions, report, progress, walkthrough }: { questions: ExamQuestion[]; report?: ReportTarget; progress?: ProgressTarget; walkthrough?: WalkthroughTarget }) {
  return <section className={styles.section} aria-labelledby="personal-order">
    <h2 id="personal-order">Your order <span className={styles.count}>· {plural(questions.length, "question")}</span></h2>
    <p className="muted">Ordered with your learning profile for this course. Each question keeps its number from the frequency order.</p>
    <ol className={`list ${styles.questions}`}>{questions.map(question => <Question key={question.id} question={question} report={report} progress={progress} walkthrough={walkthrough} />)}</ol>
  </section>;
}
