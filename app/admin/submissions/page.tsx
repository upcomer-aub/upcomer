import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { checkPendingExams, type QuestionCheck } from "@/lib/exam-precheck";
import { processingReason } from "@/lib/exam-processing-reasons";
import { examTypeLabel } from "@/lib/file-metadata-rules";
import { getReviewQueue } from "@/lib/submission-review";
import { publishSubmissionAction, rejectSubmissionAction } from "@/lib/submission-review-actions";
import { reviewMessage } from "@/lib/submission-review-rules";
import { MAX_REJECTION_REASON_LENGTH } from "@/lib/submissions";

export const dynamic = "force-dynamic";

const date = (value: Date) => `${value.toISOString().slice(0, 16).replace("T", " ")} UTC`;

type NoticeParams = { published?: string; rejected?: string; error?: string; processing?: string; reason?: string };
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

// Task 2 (C3, QA 5.1): after Publish, the notice never says questions were added when processing found none.
function Notice({ published, rejected, error, processing, reason }: NoticeParams) {
  if (error) return <p className="notice error" role="alert">{reviewMessage(error)}</p>;
  if (published && processing === "failed") return <p className="notice error" role="alert">
    Published. The file is on its course page now, but no questions were extracted from it: {processingReason(reason ?? null)}{" "}
    <Link href="/admin/processing">Open exam processing</Link></p>;
  if (published) return <p className="notice" role="status">Published. The file is on its course page now, and an exam&apos;s questions join the question bank.</p>;
  if (rejected) return <p className="notice" role="status">Rejected. The student can see the reason.</p>;
  return null;
}

// What the rule-based reader found in a pending exam, read before publishing it (Task 2, C3). Said in words, not by colour.
function QuestionCheckNote({ check }: { check?: QuestionCheck }) {
  if (!check || check.status === "unknown") return <p className="muted" role="note"><strong>Question check:</strong> not available for this file. Its questions are processed when you publish it.</p>;
  if (check.status === "found") return <p className="muted" role="note"><strong>Question check:</strong> {plural(check.count, "numbered question")} found. Publishing adds them to the question bank.</p>;
  if (check.status === "unclear") return <p className="notice" role="note"><strong>Question check:</strong> {check.message} AI processing may still find questions when you publish it.</p>;
  return <p className="notice" role="note"><strong>Question check:</strong> {check.message} Publishing adds the file to its course, but no questions to the question bank. Reject it with a reason if students need a typed copy.</p>;
}

export default async function SubmissionQueuePage({ searchParams }: { searchParams: Promise<NoticeParams & { page?: string }> }) {
  await requireAdmin("/admin/submissions");
  const { page: requestedPage, ...notice } = await searchParams;
  const { items: queue, total, page, totalPages } = await getReviewQueue(Number(requestedPage ?? 1));
  // Only the exams on this page are read, so the check stays light (at most one page of 20).
  const checks = await checkPendingExams(queue);
  return <><Link className="back" href="/admin">← Admin</Link><span className="eyebrow">Admin</span><h1>Review Submissions</h1>
    <p className="muted">Files students submitted, oldest first. Publish a file to add it to its course, or reject it with a reason.</p>
    <Notice {...notice} />
    {total > 0 && <p className="muted" role="status">{total} {total === 1 ? "submission is" : "submissions are"} waiting.</p>}
    {queue.length ? <ol className="list catalog-list" aria-label="Pending submissions">{queue.map(file => <li className="card" key={file.id}>
      <span className="eyebrow">{file.course.code} · {file.category === "EXAM" ? "Exam" : "Material"}</span><h3>{file.title}</h3>
      <p className="muted">Submitted by {file.submittedBy?.name ?? "a deleted account"} on {date(file.createdAt)}</p>
      <p className="muted">{[
        file.examType && examTypeLabel(file.examType), file.term?.name, file.year, file.professor?.name, file.topic,
      ].filter(Boolean).join(" · ") || "No details yet."}</p>
      <p className="catalog-links">
        <a href={`/files/${encodeURIComponent(file.id)}`} target="_blank" rel="noopener noreferrer" aria-label={`Open ${file.title}`}>Open file</a>
        <Link href={`/admin/files/${encodeURIComponent(file.id)}`} aria-label={`Edit details of ${file.title}`}>Edit details</Link>
      </p>
      {file.category === "EXAM" && <QuestionCheckNote check={checks.get(file.id)} />}
      <form action={publishSubmissionAction}>
        <input type="hidden" name="id" value={file.id} />
        <input type="hidden" name="page" value={page} />
        {checks.get(file.id)?.status === "none"
          ? <button className="button" type="submit" aria-label={`Publish ${file.title} without questions`}>Publish without questions</button>
          : <button className="button" type="submit" aria-label={`Publish ${file.title}`}>Publish</button>}
      </form>
      <form className="form" action={rejectSubmissionAction}>
        <input type="hidden" name="id" value={file.id} />
        <input type="hidden" name="page" value={page} />
        <label className="field">Reason for rejecting {file.title}
          <textarea name="reason" required maxLength={MAX_REJECTION_REASON_LENGTH} rows={3} />
        </label>
        <button className="button" type="submit" aria-label={`Reject ${file.title}`}>Reject</button>
      </form>
    </li>)}</ol> : <p className="card muted">No submissions are waiting for review.</p>}
    {totalPages > 1 && <nav className="pagination" aria-label="Queue pages">
      {page > 1 && <Link className="button" href={`/admin/submissions?page=${page - 1}`}>← Older</Link>}
      <span className="muted">Page {page} of {totalPages}</span>
      {page < totalPages && <Link className="button" href={`/admin/submissions?page=${page + 1}`}>Newer →</Link>}
    </nav>}
  </>;
}
