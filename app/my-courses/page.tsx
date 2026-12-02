import Link from "next/link";
import { CourseList } from "@/components/course-list";
import { Icon } from "@/components/icons";
import { requireUser } from "@/lib/auth";
import { getMyCourses } from "@/lib/my-courses";

export const dynamic = "force-dynamic";

export default async function MyCoursesPage() {
  const user = await requireUser("/my-courses");
  const courses = await getMyCourses(user.id);
  return <><div className="page-head">
      <div><span className="eyebrow">Your study space</span><h1>My Courses</h1><p className="muted">The courses you added, most recently added first.</p></div>
      <Link className="button button-secondary" href="/"><Icon name="search" size={16} />Browse Courses</Link>
    </div>
    <CourseList courses={courses} emptyMessage="You haven't added any courses yet." />
    <section className="card share-card feature" data-tone="orange" aria-labelledby="share-files">
      <span className="feature-icon" aria-hidden="true"><Icon name="upload" size={22} /></span>
      <div className="share-card-text"><h2 id="share-files">Share Your Files</h2>
        <p className="muted">Have a past exam or course material? Submit it, and an admin adds it to the course after review.</p></div>
      <div className="share-card-actions">
        <Link className="button" href="/submit"><Icon name="upload" size={16} />Submit an exam or material</Link>
        <Link className="button button-secondary" href="/my-submissions">My Submissions</Link>
      </div>
    </section>
  </>;
}
