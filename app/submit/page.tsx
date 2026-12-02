import Link from "next/link";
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
  await requireUser("/submit");
  const { error, courseId, category, examType, detectedFrom } = await searchParams;
  // Without JavaScript, an exam sent without its type comes back with the detected type to confirm (only a known type and
  // source are read from the address).
  const detected = error === "type_required" && isOfferedExamType(examType) && (detectedFrom === "file_name" || detectedFrom === "text")
    ? { type: examType, from: detectedFrom, clue: "" } as const : null;
  const [courses, terms] = await Promise.all([getUploadOptions(), getTermOptions()]);
  return <><Link className="back" href="/my-submissions">← My Submissions</Link>
    <h1>Submit an Exam or Material</h1>
    <p className="muted">Share a past exam or course material you have. An admin reviews it before other students can see it.</p>
    {/* The reason of a refusal without JavaScript shows inside the form, so it goes away while the next try is sent (fix list U7). */}
    <SubmissionForm courses={courses} terms={terms} initialCourseId={courseId} initialCategory={category === "MATERIAL" ? "MATERIAL" : "EXAM"}
      initialError={detected ? CONFIRM_DETECTED_TYPE : error ? submissionMessage(error) : ""} initialDetected={detected} />
  </>;
}
