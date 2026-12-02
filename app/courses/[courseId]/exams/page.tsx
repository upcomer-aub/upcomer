import Link from "next/link";
import { notFound } from "next/navigation";
import { ResourceList } from "@/components/resource-list";
import { ShareFileLinks } from "@/components/share-file-links";
import { getCurrentUser } from "@/lib/auth";
import { getCourseById, getCourseExams } from "@/lib/courses";

export default async function ExamsPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params;
  const [course, user] = await Promise.all([getCourseById(courseId), getCurrentUser()]);
  if (!course) notFound();
  const exams = await getCourseExams(courseId);
  return <><Link className="back" href={`/courses/${courseId}`}>← Back to {course.code}</Link><span className="eyebrow">{course.code}</span><h1>Previous Exams</h1>
    {/* Task 2 (C1): have a missing file? Share it here, with this course already chosen. */}
    <ShareFileLinks viewer={user} courseId={course.id} categories={["EXAM"]} />
    <ResourceList resources={exams} emptyMessage="No previous exams are available for this course yet." /></>;
}
