import Link from "next/link";
import { Icon } from "@/components/icons";

type Category = "EXAM" | "MATERIAL";
type Viewer = { role: string } | null;

const NOUN: Record<Category, string> = { EXAM: "an exam", MATERIAL: "a material" };

// Task 2, change C1: adding a file starts where the intent arises, inside the course, with the course (and category) already
// chosen. Each role gets the action it can actually take:
// - a student shares a file through /submit, where it waits for an admin's review (US-13);
// - an admin uploads it through the admin upload page, where it is published straight away (no one approves their own work);
// - a visitor is told to log in first: plain text, because the header's "Log in" already returns to this page (C5), and a
//   second "Log in" link on the page would only repeat it.
// The server checks every rule again; these are only links.
export function shareFileHref(viewer: Viewer, courseId: string, category: Category) {
  const course = encodeURIComponent(courseId);
  return viewer?.role === "ADMIN"
    ? `/admin/uploads/${category === "EXAM" ? "exams" : "materials"}?courseId=${course}`
    : `/submit?courseId=${course}&category=${category}`;
}

export function ShareFileLinks({ viewer, courseId, categories }: { viewer: Viewer; courseId: string; categories: Category[] }) {
  if (!viewer) return <p className="muted">Have a past exam or course material for this course? Log in to share it from here.</p>;
  const admin = viewer.role === "ADMIN";
  return <>
    <p className="catalog-links">
      {categories.map(category => <Link key={category} href={shareFileHref(viewer, courseId, category)}>
        <Icon name="upload" size={15} />{admin ? `Upload ${NOUN[category]}` : `Share ${NOUN[category]}`}
      </Link>)}
      {admin && <Link href={`/admin/files?courseId=${encodeURIComponent(courseId)}`}><Icon name="file" size={15} />Manage this course&apos;s files</Link>}
    </p>
    <p className="muted">{admin
      ? "As an admin, your uploads are published to this course straight away."
      : "An admin reviews what you share before other students can see it."}</p>
  </>;
}
