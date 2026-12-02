import Link from "next/link";
import { CourseList } from "@/components/course-list";
import { Icon } from "@/components/icons";
import { getCatalogCourses, getCatalogFilterOptions, paginateCourses } from "@/lib/catalog";
import { cleanText } from "@/lib/text";

export const dynamic = "force-dynamic";

export default async function CatalogPage({ searchParams }: { searchParams: Promise<{ page?: string; q?: string; facultyId?: string; professorId?: string }> }) {
  const { page: requestedPage, ...params } = await searchParams;
  // Null characters are dropped first: PostgreSQL refuses them (fix list S2).
  const read = (value?: string) => cleanText(value ?? "").trim();
  const filters = { query: read(params.q), facultyId: read(params.facultyId), professorId: read(params.professorId) };
  const [allCourses, { faculties, professors }] = await Promise.all([getCatalogCourses(filters), getCatalogFilterOptions()]);
  const { courses, page, totalPages } = paginateCourses(allCourses, requestedPage);
  const filtered = Boolean(filters.query || filters.facultyId || filters.professorId);
  const unknownFaculty = Boolean(filters.facultyId) && !faculties.some(faculty => faculty.id === filters.facultyId);
  const unknownProfessor = Boolean(filters.professorId) && !professors.some(professor => professor.id === filters.professorId);
  const pageHref = (number: number) => `/?${new URLSearchParams({
    ...(filters.query ? { q: filters.query } : {}),
    ...(filters.facultyId ? { facultyId: filters.facultyId } : {}),
    ...(filters.professorId ? { professorId: filters.professorId } : {}),
    page: String(number),
  })}`;
  return <><section className="hero" aria-labelledby="browse-courses">
    <span className="eyebrow">Exam prep, made simple</span>
    <h1 id="browse-courses">Browse Courses</h1>
    <p className="hero-lead">Open a course to see its previous exams and materials, then practise with real past questions and mock exams.</p>
    <ul className="hero-stats" aria-label="What you get">
      <li><Icon name="file" size={16} />Past exam papers</li>
      <li><Icon name="pencil" size={16} />Question practice</li>
      <li><Icon name="timer" size={16} />Timed mock exams</li>
      <li><Icon name="chat" size={16} />Student advice</li>
    </ul>
    <form className="search" action="/" method="get" role="search">
      <label className="search-field"><Icon name="search" /><input type="search" name="q" defaultValue={filters.query} placeholder="Search by course code or name" aria-label="Search courses" /></label>
      <select name="facultyId" defaultValue={filters.facultyId} aria-label="Filter by faculty">
        <option value="">All faculties</option>        {faculties.map(faculty => <option key={faculty.id} value={faculty.id}>{faculty.name}</option>)}
      </select>
      <select name="professorId" defaultValue={filters.professorId} aria-label="Filter by professor">
        <option value="">All professors</option>        {professors.map(professor => <option key={professor.id} value={professor.id}>{professor.name}</option>)}
      </select>
      <button className="button" type="submit"><Icon name="search" size={16} />Search</button>
    </form>
  </section>
    {unknownFaculty && <p className="muted" role="status">The selected faculty doesn&apos;t exist.</p>}
    {unknownProfessor && <p className="muted" role="status">The selected professor doesn&apos;t exist.</p>}
    <CourseList courses={courses} emptyMessage={filtered ? "No courses found." : "No courses are available yet."} />
    {totalPages > 1 && <nav className="pagination" aria-label="Course pages">
      {page > 1 && <Link className="button" href={pageHref(page - 1)}><Icon name="back" size={16} />Previous</Link>}
      <span className="muted">Page {page} of {totalPages}</span>
      {page < totalPages && <Link className="button" href={pageHref(page + 1)}>Next<Icon name="arrow" size={16} className="icon-arrow" /></Link>}
    </nav>}
  </>;
}
