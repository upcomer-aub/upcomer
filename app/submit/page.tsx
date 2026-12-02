import Link from "next/link";
import { redirect } from "next/navigation";
import { SubmissionForm } from "@/components/submission-form";
import { requireUser } from "@/lib/auth";
import { getTermOptions } from "@/lib/file-metadata";
import { submissionMessage } from "@/lib/submissions";
import { getUploadOptions } from "@/lib/uploads";

export const dynamic = "force-dynamic";

export default async function SubmitPage({ searchParams }: { searchParams: Promise<{ error?: string; courseId?: string; category?: string }> }) {
  const user = await requireUser("/submit");
  const { error, courseId, category } = await searchParams;
  // Task 2: an admin's content is published directly, never reviewed by the admin themselves, so an admin gets the admin
  // upload page for the same course and category instead of this review form.
  if (user.role === "ADMIN") {
    redirect(`/admin/uploads/${category === "MATERIAL" ? "materials" : "exams"}${courseId ? `?courseId=${encodeURIComponent(courseId)}` : ""}`);
  }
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
      initialError={error ? submissionMessage(error) : ""} />
  </>;
}
