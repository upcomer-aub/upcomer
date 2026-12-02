import Link from "next/link";
import { redirect } from "next/navigation";
import { SubmissionForm } from "@/components/submission-form";
import { CONFIRM_DETECTED_TYPE } from "@/lib/exam-type-detection";
import { isOfferedExamType } from "@/lib/file-metadata-rules";
import { requireUser } from "@/lib/auth";
import { getTermOptions } from "@/lib/file-metadata";
import { submissionMessage } from "@/lib/submissions";
import { getUploadOptions } from "@/lib/uploads";

export const dynamic = "force-dynamic";

export default async function SubmitPage({ searchParams }: {
  searchParams: Promise<{ error?: string; courseId?: string; category?: string; examType?: string; detectedFrom?: string }>;
}) {
  const user = await requireUser("/submit");
  const { error, courseId, category, examType, detectedFrom } = await searchParams;
  // Only one of the four offered types is read from the address, and only for an exam.
  const offered = category !== "MATERIAL" && isOfferedExamType(examType) ? examType : undefined;
  // Task 2: an admin's content is published directly, never reviewed by the admin themselves, so an admin gets the admin
  // upload page for the same course and category instead of this review form (with the exam type the link gave).
  if (user.role === "ADMIN") {
    const query = new URLSearchParams();
    if (courseId) query.set("courseId", courseId);
    if (offered) query.set("examType", offered);
    const search = query.toString();
    redirect(`/admin/uploads/${category === "MATERIAL" ? "materials" : "exams"}${search ? `?${search}` : ""}`);
  }
  // Without JavaScript, an exam sent without its type comes back with the detected type to confirm (only a known type and
  // source are read from the address). Otherwise a type in the address was given by the course's "Share an exam" link (the
  // exam chosen there). Nothing else pre-selects a type.
  const detected = error === "type_required" && offered && (detectedFrom === "file_name" || detectedFrom === "text")
    ? { type: offered, from: detectedFrom, clue: "" } as const : null;
  const given = !detected && error !== "type_required" ? offered : undefined;
  const [courses, terms] = await Promise.all([getUploadOptions(), getTermOptions()]);
  // Task 2 (C1): opened from a course, the way back is to that course.
  const fromCourse = courseId ? courses.find(course => course.id === courseId) : undefined;
  return <>{fromCourse
      ? <Link className="back" href={`/courses/${encodeURIComponent(fromCourse.id)}`}>← Back to {fromCourse.code}</Link>
      : <Link className="back" href="/my-submissions">← My Submissions</Link>}
    <h1>Submit an Exam or Material</h1>
    <p className="muted">Share a past exam or course material you have. An admin reviews it before other students can see it.</p>
    {/* The reason of a refusal without JavaScript shows inside the form, so it goes away while the next try is sent (fix list U7). */}
    <SubmissionForm courses={courses} terms={terms} initialCourseId={courseId} initialCategory={category === "MATERIAL" ? "MATERIAL" : "EXAM"}
      initialError={detected ? CONFIRM_DETECTED_TYPE : error ? submissionMessage(error) : ""} initialDetected={detected} initialExamType={given} />
  </>;
}
