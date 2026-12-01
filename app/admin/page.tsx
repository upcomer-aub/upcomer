import Link from "next/link";
import { requireAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

// The admin home (fix list I3): one page that links to every admin area, so none is reachable only by its URL. The
// header's "Admin" link opens it. It reads nothing but the session.
const AREAS = [
  { href: "/admin/catalog", title: "Catalog", text: "Faculties, courses, professors, and terms students see in the catalog.", action: "Manage catalog" },
  { href: "/admin/files", title: "Files", text: "Tag uploaded files with their course, professor, year, term, topic, and type.", action: "Manage files" },
  { href: "/admin/submissions", title: "Submissions", text: "Exams and materials students submitted, oldest first. Publish them or reject them with a reason.", action: "Review submissions" },
  { href: "/admin/uploads", title: "Uploads", text: "Add previous exams and course materials.", action: "Upload content" },
  { href: "/admin/processing", title: "Processing", text: "Question extraction of each uploaded exam, with failures to retry.", action: "Open processing" },
  { href: "/admin/questions", title: "Question bank", text: "Extracted questions per course, grouped and ranked by how often they appear.", action: "Open question bank" },
  { href: "/admin/questions", title: "Answer keys", text: "Key points mock exams are marked against. Open a course in the question bank, then its answer keys.", action: "Choose a course" },
  { href: "/admin/reports", title: "Question reports", text: "Questions students reported as wrong or grouped wrongly, with their reasons.", action: "Open question reports" },
  { href: "/admin/advice-reports", title: "Advice reports", text: "Student advice that other students reported. Remove it, or keep it and dismiss the reports.", action: "Open advice reports" },
  { href: "/admin/monitoring", title: "Monitoring", text: "Errors and warnings from every feature, with alerts when errors pile up.", action: "Open monitoring" },
  { href: "/admin/performance", title: "Performance", text: "Speed, availability, active students, load tests, reliability and test coverage.", action: "Open performance" },
];

export default async function AdminPage() {
  await requireAdmin("/admin");
  return <><span className="eyebrow">Admin</span><h1>Admin</h1><p className="muted">Everything admins manage, in one place.</p>
    <div className="grid">
      {AREAS.map(area => <section className="card" key={area.title}>
        <h2>{area.title}</h2><p className="muted">{area.text}</p>
        <Link className="button" href={area.href}>{area.action}</Link>
      </section>)}
    </div>
  </>;
}
