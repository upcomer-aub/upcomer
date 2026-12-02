import Link from "next/link";
import { notFound } from "next/navigation";
import { ResourceList } from "@/components/resource-list";
import { ShareFileLinks } from "@/components/share-file-links";
import { getCurrentUser } from "@/lib/auth";
import { getCourseById, getCourseMaterials } from "@/lib/courses";

export default async function MaterialsPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params;
  const [course, user] = await Promise.all([getCourseById(courseId), getCurrentUser()]);
  if (!course) notFound();
  const materials = await getCourseMaterials(courseId);
  return <><Link className="back" href={`/courses/${courseId}`}>← Back to {course.code}</Link><span className="eyebrow">{course.code}</span><h1>Course Materials</h1>
    {/* Task 2 (C1): have a missing file? Share it here, with this course already chosen. */}
    <ShareFileLinks viewer={user} courseId={course.id} categories={["MATERIAL"]} />
    <ResourceList resources={materials} emptyMessage="No course materials are available yet." /></>;
}
