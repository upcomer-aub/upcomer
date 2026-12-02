import Link from "next/link";
import { CourseList } from "@/components/course-list";
import { Icon } from "@/components/icons";
import { PendingSubmitButton } from "@/components/pending-submit-button";
import { requireUser } from "@/lib/auth";
import { getCourseById } from "@/lib/courses";
import { getMyCourses } from "@/lib/my-courses";
import { addCourseAction, removeCourseAction } from "@/lib/my-courses-actions";

export const dynamic = "force-dynamic";

// Task 2 (C8, US-07): after a removal, name the course that was removed and offer to add it back. The course is looked up
// by its ID, so the address can never make the page show text of its own; an unknown ID shows no notice.
async function RemovedNotice({ courseId }: { courseId: string }) {
  const course = await getCourseById(courseId).catch(() => null);
  if (!course) return null;
  return <div className="notice" role="status">
    <p>Removed {course.code} from My Courses.</p>
    <form action={addCourseAction}>
      <input type="hidden" name="courseId" value={course.id} />
      <PendingSubmitButton className="button button-secondary" label={`Add ${course.code} back`} ariaLabel={`Add ${course.code} back to My Courses`}
        pendingLabel="Adding…" pendingAriaLabel={`Adding ${course.code} back to My Courses`} />
    </form>
  </div>;
}

// The props are optional (older tests and callers render the page without any), and Next only accepts an optional
// first argument typed as unknown; it is narrowed to the one search parameter the page reads.
type MyCoursesProps = { searchParams?: Promise<{ removed?: string }> };
export default async function MyCoursesPage(props?: unknown) {
  const user = await requireUser("/my-courses");
  const { removed } = (await (props as MyCoursesProps | undefined)?.searchParams) ?? {};
  const courses = await getMyCourses(user.id);
  return <><div className="page-head">
      <div><span className="eyebrow">Your study space</span><h1>My Courses</h1><p className="muted">The courses you added, most recently added first.</p></div>
      <Link className="button button-secondary" href="/"><Icon name="search" size={16} />Browse Courses</Link>
    </div>
    {removed && await RemovedNotice({ courseId: removed })}
    <CourseList courses={courses} emptyMessage="You haven't added any courses yet." action={course => <form action={removeCourseAction}>
      <input type="hidden" name="courseId" value={course.id} />
      <PendingSubmitButton className="button button-secondary" label="Remove" ariaLabel={`Remove ${course.code} from My Courses`}
        pendingLabel="Removing…" pendingAriaLabel={`Removing ${course.code} from My Courses`} />
    </form>} />
    {/* Task 2: an admin's files are published directly, so an admin gets the upload pages, not the review form. */}
    {user.role === "ADMIN"
      ? <section className="card share-card feature" data-tone="orange" aria-labelledby="share-files">
        <span className="feature-icon" aria-hidden="true"><Icon name="upload" size={22} /></span>
        <div className="share-card-text"><h2 id="share-files">Add Content</h2>
          <p className="muted">As an admin, your uploads are published to the course straight away, without review.</p></div>
        <div className="share-card-actions">
          <Link className="button" href="/admin/uploads"><Icon name="upload" size={16} />Upload an exam or material</Link>
          <Link className="button button-secondary" href="/admin">Admin home</Link>
        </div>
      </section>
      : <section className="card share-card feature" data-tone="orange" aria-labelledby="share-files">
        <span className="feature-icon" aria-hidden="true"><Icon name="upload" size={22} /></span>
        <div className="share-card-text"><h2 id="share-files">Share Your Files</h2>
          <p className="muted">Have a past exam or course material? Submit it, and an admin adds it to the course after review.</p></div>
        <div className="share-card-actions">
          <Link className="button" href="/submit"><Icon name="upload" size={16} />Submit an exam or material</Link>
          <Link className="button button-secondary" href="/my-submissions">My Submissions</Link>
        </div>
      </section>}
  </>;
}
