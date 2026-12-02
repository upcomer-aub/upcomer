import Link from "next/link";
import { FileMetadataNotice } from "@/components/file-metadata-notice";
import { requireAdmin } from "@/lib/auth";
import { getAdminFiles } from "@/lib/file-metadata";
import { examTypeLabel, isOfferedExamType } from "@/lib/file-metadata-rules";
import { getUploadOptions } from "@/lib/uploads";

export const dynamic = "force-dynamic";

export default async function AdminFilesPage({ searchParams }: { searchParams: Promise<{ courseId?: string; type?: string; saved?: string; error?: string; cleanup?: string }> }) {
  await requireAdmin("/admin/files");
  const { courseId: requested, type, ...notice } = await searchParams;
  const courseId = requested?.trim() ?? "";
  // "Exam type missing": the exam papers that still need Exam 1, Exam 2, Midterm or Final (none, or Quiz or Other).
  const typeMissing = type === "missing";
  const [files, courses] = await Promise.all([getAdminFiles(courseId || undefined, { typeMissing }), getUploadOptions()]);
  const unknownCourse = Boolean(courseId) && !courses.some(course => course.id === courseId);
  return <><Link className="back" href="/admin/catalog">← Back to catalog</Link><span className="eyebrow">Admin</span><h1>Files</h1>
    <p className="muted">Tag each exam and material with its course, professor, year, term, topic, and type.</p>
    <FileMetadataNotice {...notice} />
    {notice.cleanup === "1" && <p className="notice" role="alert">The file was removed, but old storage cleanup needs an administrator&apos;s attention. Check monitoring.</p>}
    <form className="search" action="/admin/files" method="get" role="search">
      <select name="courseId" defaultValue={courseId} aria-label="Filter by course">
        <option value="">All courses</option>
        {courses.map(course => <option key={course.id} value={course.id}>{course.code} — {course.name}</option>)}
      </select>
      <select name="type" defaultValue={typeMissing ? "missing" : ""} aria-label="Filter by exam type">
        <option value="">All files</option>
        <option value="missing">Exam type missing</option>
      </select>
      <button className="button" type="submit">Filter</button>
    </form>
    {unknownCourse && <p className="muted" role="status">The selected course doesn&apos;t exist.</p>}
    {files.length ? <ul className="list catalog-list">{files.map(file => <li className="card" key={file.id}>
      <span className="eyebrow">{file.course.code} · {file.category === "EXAM" ? "Exam" : "Material"}</span><h3>{file.title}</h3>
      {(file.status === "PENDING" || file.status === "REJECTED") && <p className="muted"><span className={`status-tag status-${file.status.toLowerCase()}`}>{file.status === "PENDING" ? "Pending review" : "Rejected"}</span> Not visible to students (US-13).</p>}
      <p className="muted">{[
        file.category === "EXAM" && (isOfferedExamType(file.examType) ? examTypeLabel(file.examType) : file.examType ? `${examTypeLabel(file.examType)} (choose an exam type)` : "Exam type missing"), file.term?.name, file.year, file.professor?.name, file.topic,
      ].filter(Boolean).join(" · ") || "No details yet."}</p>
      <p className="catalog-links">
        <Link href={`/admin/files/${encodeURIComponent(file.id)}`} aria-label={`Edit ${file.title}`}>Edit</Link>
        <Link href={`/courses/${file.courseId}/${file.category === "EXAM" ? "exams" : "materials"}`}>Open course page</Link>
      </p>
    </li>)}</ul> : <p className="card muted">{typeMissing ? "Every exam paper has its exam type." : courseId ? "No files for this course yet." : "No files yet."}</p>}
  </>;
}
