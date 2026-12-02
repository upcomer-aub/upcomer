import Link from "next/link";
import { UploadForm } from "@/components/upload-form";
import { requireAdmin } from "@/lib/auth";
import { getTermOptions } from "@/lib/file-metadata";
import { isOfferedExamType } from "@/lib/file-metadata-rules";
import { getUploadOptions } from "@/lib/uploads";

export const dynamic = "force-dynamic";

// `examType`: given by a course's "Upload an exam" link (the exam chosen there); only one of the four offered types is read.
export default async function UploadExamPage({ searchParams }: { searchParams: Promise<{ courseId?: string; examType?: string }> }) {
  await requireAdmin("/admin/uploads/exams");
  const { courseId, examType } = await searchParams;
  const [courses, terms] = await Promise.all([getUploadOptions(), getTermOptions()]);
  return <><Link className="back" href="/admin/uploads">← Back to uploads</Link><span className="eyebrow">Admin</span><h1>Upload Previous Exam</h1><UploadForm category="EXAM" courses={courses} terms={terms} initialCourseId={courseId} initialExamType={isOfferedExamType(examType) ? examType : undefined} /></>;
}
