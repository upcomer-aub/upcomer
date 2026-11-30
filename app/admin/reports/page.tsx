import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { REASON_LABELS } from "@/lib/question-report-rules";
import { closeQuestionReportsAction } from "@/lib/question-report-admin-actions";
import { getReportQueue, type ReportQueueItem } from "@/lib/question-reports";
import styles from "./reports.module.css";

export const dynamic = "force-dynamic";

const date = (value: Date) => `${value.toISOString().slice(0, 16).replace("T", " ")} UTC`;
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

const MESSAGES: Record<string, string> = {
  invalid_decision: "Choose to resolve or dismiss the reports.",
  not_found: "That question has no open reports any more. Another admin may have closed them already.",
  unexpected: "Your decision could not be saved. Please try again.",
};
// Any other value (for example one typed into the URL) gets the general message, never the value itself.
const message = (error: string) => (Object.hasOwn(MESSAGES, error) ? MESSAGES[error] : MESSAGES.unexpected);

// Resolve or Dismiss for one reported question (fix list S1). A regrouped question has no group, so its reports are named.
function Decision({ item, page, decision, label, className }: { item: ReportQueueItem; page: number; decision: "resolve" | "dismiss"; label: string; className: string }) {
  const name = `${item.course.code}${item.rank !== null ? ` rank ${item.rank}` : ""} question`;
  return <form action={closeQuestionReportsAction}>
    {item.groupId ? <input type="hidden" name="groupId" value={item.groupId} />
      : item.reports.map(report => <input key={report.id} type="hidden" name="reportId" value={report.id} />)}
    <input type="hidden" name="page" value={page} />
    <input type="hidden" name="decision" value={decision} />
    <button className={`button ${className}`} type="submit" aria-label={`${label} the reports of the ${name}`}>{label}</button>
  </form>;
}

export default async function QuestionReportsPage({ searchParams }: { searchParams: Promise<{ page?: string; resolved?: string; dismissed?: string; error?: string }> }) {
  await requireAdmin("/admin/reports");
  const { page: requestedPage, resolved, dismissed, error } = await searchParams;
  const { items, total, reportCount, page, totalPages } = await getReportQueue(Number(requestedPage ?? 1));
  return <><Link className="back" href="/admin/catalog">← Back to catalog</Link><span className="eyebrow">Admin</span><h1>Question Reports</h1>
    <p className="muted">Questions students reported from the Upcomer Exam, reported longest ago first. Reports of the same question are shown together.</p>
    <p className="muted">Resolve a question once it is corrected; dismiss its reports when nothing is wrong. Either way the reports close, and students can report the question again.</p>
    {error ? <p className="notice error" role="alert">{message(error)}</p>
      : resolved ? <p className="notice" role="status">The reports were resolved and left the queue.</p>
      : dismissed ? <p className="notice" role="status">The reports were dismissed and left the queue.</p>
      : null}
    {total > 0 && <p className="muted" role="status">{plural(total, "question")} with {plural(reportCount, "open report")}.</p>}
    {items.length ? <ol className="list catalog-list" aria-label="Reported questions">{items.map(item => <li className="card" key={item.key}>
      <span className="eyebrow">{item.course.code}{item.rank !== null && ` · Rank ${item.rank}`}{item.paperCount !== null && ` · ${plural(item.paperCount, "paper")}`}</span>
      <h3>{item.text}</h3>
      {!item.groupId && <p className="notice" role="note">This question was regrouped after it was reported, so the text is the one the student saw.</p>}
      <p className="muted">Reported by {plural(item.reports.length, "student")}, first on {date(item.firstReportedAt)} · {item.reasons.map(entry =>
        `${REASON_LABELS[entry.reason]}${entry.count > 1 ? ` ×${entry.count}` : ""}`).join(" · ")}</p>
      {item.reports.some(report => report.note) && <ul aria-label={`Details from students about ${item.text}`}>{item.reports.filter(report => report.note).map(report =>
        <li key={report.id}><span className="muted">{REASON_LABELS[report.reason]}, {date(report.createdAt)}:</span> {report.note}</li>)}</ul>}
      <div className={styles.decisions}>
        <Decision item={item} page={page} decision="resolve" label="Resolve" className="" />
        <Decision item={item} page={page} decision="dismiss" label="Dismiss" className={styles.dismiss} />
      </div>
      <p className="catalog-links">
        {item.questionId && <Link href={`/admin/questions/${encodeURIComponent(item.course.id)}/${encodeURIComponent(item.questionId)}`}>Correct this question</Link>}
        <Link href={`/courses/${encodeURIComponent(item.course.id)}/exam`}>Open the {item.course.code} Upcomer Exam</Link>
        <Link href="/admin/questions">Open the question bank</Link>
      </p>
    </li>)}</ol> : <p className="card muted">No questions are reported.</p>}
    {totalPages > 1 && <nav className="pagination" aria-label="Report pages">
      {page > 1 && <Link className="button" href={`/admin/reports?page=${page - 1}`}>← Older</Link>}
      <span className="muted">Page {page} of {totalPages}</span>
      {page < totalPages && <Link className="button" href={`/admin/reports?page=${page + 1}`}>Newer →</Link>}
    </nav>}
  </>;
}
